import { columnSolid, daisSolid, fallenSolid, guardianSolid, logSolid, ringSolid, sageSolid, shrineSolid, spireSolid, wallSolid, beastSolid, blockSolid, mammothSolid, mineSolid, skullSolid, steleSolid, CHUNK, ISLES, Kind, PROP_STRIDE, WATER_Y, createRng, towers } from '@reincarnate/shared';
import {
  Color, DoubleSide, DynamicDrawUsage, Frustum, Group, InstancedBufferGeometry, InstancedInterleavedBuffer,
  InterleavedBufferAttribute, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh,
  MeshDepthMaterial, MeshLambertMaterial, OrthographicCamera, PlaneGeometry, RGBADepthPacking, Scene, ShaderMaterial,
  Sphere, Vector2, Vector4, WebGLRenderTarget, type BufferGeometry, type PerspectiveCamera, type Texture,
  type WebGLRenderer,
} from 'three';
import type { QualityPreset } from '../core/quality';
import type { Generator } from './generator';
import { PLANT_SIZE, buildIsle, buildPlant, buildRelic, buildRock, buildShard, buildTower } from './shapes';
import { ATLAS_SIZE } from './textures';
import { SURFACE_GLSL, WIND_GLSL, patchMaterial, surface } from './uniforms';

/** Half-width of a crossfade as a share of the switch distance. */
export const FADE = 0.08;
/** Props this close are kept even off screen, because their shadows can be on screen. */
const SHADOW_KEEP = 48;

/** Props smaller than this count as farther away, so pebbles and shrubs never cost as much as boulders and trees. */
const DETAIL_SIZE = 0.7;
const DETAIL_MAX = 2.5;
const DETAIL_MAX_ROCK = 4.01;
const INSTANCE_GLSL = /* glsl */ `
  attribute vec4 aPlace, aLook;
  uniform vec4 uLod;
  varying vec2 vFade;
  varying float vTint, vBloom;
  void lodFade(vec3 at) {
    vBloom = aLook.z > 4.5 && aLook.z < 6.5 ? 1.0 : 0.0;
    float d = distance(at.xz, cameraPosition.xz) * (aLook.z < ${Kind.rock}.5 ? clamp(${DETAIL_SIZE} / aPlace.w, 1.0, aLook.z > ${Kind.rock - 1}.5 ? ${DETAIL_MAX_ROCK} : ${DETAIL_MAX}) : 1.0);
    vFade = vec2(smoothstep(uLod.x, uLod.y, d), smoothstep(uLod.z, uLod.w, d));
    vTint = aLook.y;
  }
  vec3 spin(vec3 v) {
    float s = sin(aLook.x), c = cos(aLook.x);
    return vec3(c * v.x + s * v.z, v.y, c * v.z - s * v.x);
  }`;
const LOOK_GLSL = /* glsl */ `
  uniform float uDay;
  varying vec2 vFade;
  varying float vTint, vBloom;
  // Every tree has its own tone; cherries range from near white to deep rose.
  /** Snow on what grows in the ice: thick on needles and leaves, and blossom is as pale as the snow; bark stays dark. */
  vec3 snowed(vec3 c, float clump) {
    if (vTint < 1.5) return c;
    float light = dot(c, vec3(0.3, 0.6, 0.1));
    float much = vBloom > 0.5 ? smoothstep(0.08, 0.22, light) * 0.8 : step(c.r, c.g) * smoothstep(0.4, 0.62, clump) * 0.8;
    return mix(c, mix(vec3(0.34, 0.46, 0.6), vec3(0.8, 0.8, 0.86), clamp(light * 1.3 + clump * 0.5 - 0.15, 0.0, 1.0)), much);
  }
  vec3 shadeOf() {
    float t = vTint - 2.0 * step(1.5, vTint);
    vec3 leaf = mix(vec3(0.7, 0.84, 0.86), vec3(1.2, 1.08, 0.84), t);
    vec3 bloom = mix(vec3(1.06, 1.08, 1.06), vec3(1.02, 0.76, 0.84), t);
    return mix(leaf, bloom, vBloom);
  }
  // Neighbouring LODs keep complementary pixels, so a crossfade never shows a gap.
  float dither() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
  void ditherFade() {
    float t = dither();
    if (t >= vFade.x || t < vFade.y) discard;
  }`;

/** Every kind that grows, in the order of their numbers. */
const PLANTS = Array.from({ length: Kind.rock }, (_, k) => k);

interface Bucket {
  near: number;
  far: number;
  lod: Vector4;
  buffer: InstancedInterleavedBuffer;
  data: Float32Array;
  count: number;
  mesh: Mesh<InstancedBufferGeometry>;
}
interface Chunk {
  data: Float32Array;
  /** Everything that grows here by nature, felled or not. */
  raw: Float32Array;
  x: number;
  z: number;
  sphere: Sphere;
}

/** Draws every tree, rock, tower and island from a handful of instanced meshes. */
export class Scatter {
  readonly group = new Group();
  private readonly chunks = new Map<string, Chunk>();
  private readonly requested = new Set<string>();
  /** buckets[kind] is ordered from nearest to farthest. */
  private readonly buckets: Bucket[][] = [];
  private readonly global: Float32Array;
  private readonly frustum = new Frustum();
  private readonly matrix = new Matrix4();
  private readonly lastPose = new Vector4(Infinity, 0, 0, 0);
  /** Says which plants and rocks are not there any more. */
  missing: ((p: Float32Array, k: number) => boolean) | null = null;
  private treeDist = 400;
  private dirty = true;
  private centerX = NaN;
  private centerZ = NaN;

  constructor(private readonly gen: Generator, renderer: WebGLRenderer, atlas: Texture) {
    const plant = (lod: Vector4) => {
      const mat = this.plantMaterial(atlas, lod);
      return { mat, depth: this.plantDepth(atlas, lod) };
    };
    const solid = (lod: Vector4) => ({ mat: this.solidMaterial(lod), depth: this.solidDepth(lod) });
    const geos = PLANTS.map((k) => [buildPlant(k, 0), buildPlant(k, 1), buildPlant(k, 2)]);

    const impostor = this.addBucket(new PlaneGeometry(1, 1).translate(0, 0.5, 0), 16000, (lod) => ({
      mat: this.impostorMaterial(bakeImpostors(renderer, atlas, geos.map((g) => g[0]!)), lod), depth: null,
    }));
    PLANTS.forEach((k, i) => {
      this.buckets[k] = [
        this.addBucket(geos[i]![0]!, 700, plant), this.addBucket(geos[i]![1]!, 1500, plant),
        this.addBucket(geos[i]![2]!, 3000, (lod) => ({ mat: plant(lod).mat, depth: null })), impostor,
      ];
    });
    this.buckets[Kind.rock] = [
      this.addBucket(buildRock(3), 80, solid),
      this.addBucket(buildRock(2), 400, solid),
      this.addBucket(buildRock(1), 1500, (lod) => ({ mat: this.solidMaterial(lod), depth: null })),
    ];
    this.buckets[Kind.tower] = [
      this.addBucket(buildTower(0), 60, solid),
      this.addBucket(buildTower(1), 300, (lod) => ({ mat: this.solidMaterial(lod), depth: null })),
      this.addBucket(buildTower(2), 900, (lod) => ({ mat: this.solidMaterial(lod), depth: null })),
    ];
    this.buckets[Kind.isle] = [this.addBucket(buildIsle(), 16, (lod) => ({ mat: this.solidMaterial(lod), depth: null }))];
    this.buckets[Kind.shard] = [this.addBucket(buildShard(), 400, solid), this.addBucket(buildShard(), 1500, (lod) => ({ mat: this.solidMaterial(lod), depth: null }))];
    for (const [kind, s, hard, many] of [[Kind.block, blockSolid(), true, 300], [Kind.beast, beastSolid(), false, 40], [Kind.skull, skullSolid(), false, 40], [Kind.mammoth, mammothSolid(), false, 40], [Kind.mine, mineSolid(), true, 24], [Kind.stele, steleSolid(), true, 40],
      [Kind.column, columnSolid(), true, 90], [Kind.fallen, fallenSolid(), true, 60], [Kind.wall, wallSolid(), true, 60], [Kind.guardian, guardianSolid(), false, 50], [Kind.shrine, shrineSolid(), true, 20], [Kind.dais, daisSolid(), true, 16],
      [Kind.log, logSolid(), false, 90], [Kind.ring, ringSolid(), true, 16], [Kind.sage, sageSolid(false), false, 16], [Kind.warlord, sageSolid(true), false, 16], [Kind.spire, spireSolid(), true, 16]] as const) {
      const geo = buildRelic(s, hard);
      this.buckets[kind] = [this.addBucket(geo, many, solid), this.addBucket(geo, many, (lod) => ({ mat: this.solidMaterial(lod), depth: null }))];
    }
    this.global = globalProps();
  }

  applyQuality(q: QualityPreset): void {
    this.treeDist = q.treeDistance;
    const s = q.lodScale;
    const edges: [number, number[]][] = [
      [Kind.rock, [10 * s, 38 * s, q.treeDistance]],
      [Kind.tower, [150 * s, 420 * s, q.viewDistance]],
      [Kind.isle, [q.viewDistance]],
      ...[Kind.shard, Kind.block, Kind.beast, Kind.skull, Kind.mammoth, Kind.mine, Kind.stele, Kind.column, Kind.fallen, Kind.wall, Kind.guardian, Kind.shrine, Kind.dais, Kind.log, Kind.ring, Kind.sage, Kind.warlord, Kind.spire].map((k): [number, number[]] => [k, [(k > Kind.block ? 48 : 32) * s, q.treeDistance]]),
    ];
    for (const k of PLANTS) {
      edges.push([k, [24 * s, 60 * s, 125 * s, q.treeDistance]]);
    }
    for (const [kind, far] of edges) {
      this.buckets[kind]!.forEach((b, i) => {
        b.near = i === 0 ? 0 : far[i - 1]!;
        b.far = far[i]!;
        b.lod.set(i === 0 ? -2 : b.near * (1 - FADE), i === 0 ? -1 : b.near * (1 + FADE),
          b.far * (1 - FADE), b.far * (1 + FADE));
      });
    }
    this.dirty = true;
    this.centerX = NaN;
  }

  hasChunk(cx: number, cz: number): boolean {
    return this.chunks.has(`${cx},${cz}`);
  }

  update(cam: PerspectiveCamera): void {
    const p = cam.position;
    this.stream(p.x, p.z);
    const e = cam.matrixWorld.elements;
    const l = this.lastPose;
    // Rebuild only when the view changed enough; the padded frustum covers the slack.
    const moved = Math.abs(p.x - l.x) + Math.abs(p.z - l.y) > 0.6;
    const turned = Math.abs(e[8]! - l.z) + Math.abs(e[10]! - l.w) > 0.03;
    if (!this.dirty && !moved && !turned) return;
    this.dirty = false;
    l.set(p.x, p.z, e[8]!, e[10]!);
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));

    for (const list of this.buckets) for (const b of list) b.count = 0;
    const reach = this.treeDist * (1 + FADE) + CHUNK * 0.71;
    for (const c of this.chunks.values()) {
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d > reach) continue;
      if (d < SHADOW_KEEP + CHUNK * 0.71 || this.frustum.intersectsSphere(c.sphere)) this.collect(c.data, p.x, p.z, false);
    }
    this.collect(this.global, p.x, p.z, true);

    for (const list of this.buckets) {
      for (const b of list) {
        b.mesh.geometry.instanceCount = b.count;
        b.mesh.visible = b.count > 0;
        if (b.count === 0) continue;
        b.buffer.clearUpdateRanges();
        b.buffer.addUpdateRange(0, b.count * PROP_STRIDE);
        b.buffer.needsUpdate = true;
      }
    }
  }

  private readonly testSphere = new Sphere();

  private collect(d: Float32Array, px: number, pz: number, cull: boolean): void {
    for (let i = 0; i < d.length; i += PROP_STRIDE) {
      const dist = Math.hypot(d[i]! - px, d[i + 2]! - pz);
      const list = this.buckets[d[i + 6]!]!;
      // Pebbles are not worth drawing from afar.
      if (d[i + 6] === Kind.rock && dist > 30 + d[i + 3]! * 110) continue;
      if (cull && dist > SHADOW_KEEP) {
        const h = d[i + 7]!;
        const s = this.testSphere;
        s.center.set(d[i]!, d[i + 1]!, d[i + 2]!);
        s.radius = Math.max(h, d[i + 3]!) * 1.3 + 12;
        if (!this.frustum.intersectsSphere(s)) continue;
      }
      const seen = d[i + 6]! <= Kind.rock ? dist * Math.min(d[i + 6] === Kind.rock ? DETAIL_MAX_ROCK : DETAIL_MAX, Math.max(1, DETAIL_SIZE / d[i + 3]!)) : dist;
      for (const b of list) {
        if (seen < b.near * (1 - FADE) || seen > b.far * (1 + FADE)) continue;
        const o = b.count * PROP_STRIDE;
        if (o >= b.data.length) continue;
        for (let k = 0; k < PROP_STRIDE; k++) b.data[o + k] = d[i + k]!;
        b.count++;
      }
    }
  }

  private stream(x: number, z: number): void {
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    if (cx === this.centerX && cz === this.centerZ) return;
    const r = Math.ceil(this.treeDist / CHUNK) + 1;
    const want: [number, number, number][] = [];
    for (let j = -r; j <= r; j++) {
      for (let i = -r; i <= r; i++) {
        const d = Math.hypot(i, j);
        if (d <= r + 0.5 && !this.chunks.has(`${cx + i},${cz + j}`)) want.push([cx + i, cz + j, d]);
      }
    }
    want.sort((a, b) => a[2] - b[2]);
    let left = want.length;
    for (const [ix, iz] of want) {
      if (this.gen.busy) break;
      left--;
      const key = `${ix},${iz}`;
      if (this.requested.has(key)) continue;
      this.requested.add(key);
      this.gen.props(ix, iz, (data) => this.addChunk(key, ix, iz, data));
    }
    if (left > 0) return;
    this.centerX = cx;
    this.centerZ = cz;
    for (const [key, c] of this.chunks) {
      if (Math.hypot(c.x - x, c.z - z) > (r + 4) * CHUNK) this.chunks.delete(key);
    }
  }

  /** Looks again at what is missing around a place. */
  renew(x: number, z: number, reach: number): void {
    for (const c of this.chunks.values()) if (Math.max(Math.abs(c.x - x), Math.abs(c.z - z)) < CHUNK / 2 + reach) c.data = this.present(c.raw);
    this.dirty = true;
  }

  private present(raw: Float32Array): Float32Array {
    const { missing } = this;
    if (!missing) return raw;
    const keep: number[] = [];
    for (let k = 0; k < raw.length; k += PROP_STRIDE) if (!missing(raw, k)) keep.push(k);
    if (keep.length * PROP_STRIDE === raw.length) return raw;
    const out = new Float32Array(keep.length * PROP_STRIDE);
    keep.forEach((k, i) => out.set(raw.subarray(k, k + PROP_STRIDE), i * PROP_STRIDE));
    return out;
  }

  private addChunk(key: string, ix: number, iz: number, data: Float32Array): void {
    this.requested.delete(key);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 1; i < data.length; i += PROP_STRIDE) {
      lo = Math.min(lo, data[i]!);
      hi = Math.max(hi, data[i]! + 17);
    }
    if (data.length === 0) lo = hi = 0;
    const x = (ix + 0.5) * CHUNK;
    const z = (iz + 0.5) * CHUNK;
    const sphere = new Sphere();
    sphere.center.set(x, (lo + hi) / 2, z);
    // Extra padding hides the lag between view changes and rebuilds.
    sphere.radius = Math.hypot(CHUNK * 0.71, (hi - lo) / 2) + 14;
    this.chunks.set(key, { data: this.present(data), raw: data, x, z, sphere });
    this.dirty = true;
  }

  private addBucket(
    base: BufferGeometry, capacity: number,
    make: (lod: Vector4) => { mat: MeshLambertMaterial; depth: MeshDepthMaterial | null },
  ): Bucket {
    const lod = new Vector4();
    const { mat, depth } = make(lod);
    const geo = new InstancedBufferGeometry();
    geo.setIndex(base.index);
    for (const [name, attr] of Object.entries(base.attributes)) geo.setAttribute(name, attr);
    const data = new Float32Array(capacity * PROP_STRIDE);
    const buffer = new InstancedInterleavedBuffer(data, PROP_STRIDE).setUsage(DynamicDrawUsage) as InstancedInterleavedBuffer;
    geo.setAttribute('aPlace', new InterleavedBufferAttribute(buffer, 4, 0));
    geo.setAttribute('aLook', new InterleavedBufferAttribute(buffer, 4, 4));
    geo.instanceCount = 0;
    const mesh = new Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    if (depth) {
      mesh.castShadow = true;
      mesh.customDepthMaterial = depth;
    }
    this.group.add(mesh);
    return { near: 0, far: 0, lod, buffer, data, count: 0, mesh };
  }

  private plantMaterial(atlas: Texture, lod: Vector4): MeshLambertMaterial {
    return patchMaterial(new MeshLambertMaterial({ map: atlas, vertexColors: true, side: DoubleSide, alphaTest: 0.4 }), {
      key: 'plant',
      uniforms: { uLod: { value: lod } },
      vertexPars: PLANT_VERTEX,
      normal: 'vec3 objectNormal = spin(normal);',
      position: PLANT_POSITION,
      fragmentPars: `${LOOK_GLSL}
        uniform sampler2D uNoise;
        #define NEAR_FADE() if (dither() > smoothstep(1.8, 5.5, distance(vWorld, cameraPosition))) discard`,
      leafy: true,
      glow: BLOOM_FILL,
      color: /* glsl */ `
        // Leaves right in front of the lens dissolve instead of hiding the player.
        NEAR_FADE();
        ditherFade();
        ${MIP_ALPHA}
        diffuseColor.rgb = snowed(diffuseColor.rgb * shadeOf(), texture2D(uNoise, vWorld.xz * 0.11 + vWorld.y * 0.19).r);`,
    });
  }

  private plantDepth(atlas: Texture, lod: Vector4): MeshDepthMaterial {
    return patchMaterial(new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: atlas, alphaTest: 0.4, side: DoubleSide }), {
      key: 'plant-depth', uniforms: { uLod: { value: lod } }, vertexPars: PLANT_VERTEX, position: PLANT_POSITION,
    });
  }

  private solidMaterial(lod: Vector4): MeshLambertMaterial {
    return surface({ vertexColors: true }, {
      key: 'solid',
      uniforms: { uLod: { value: lod } },
      vertexPars: `${INSTANCE_GLSL} varying float vKind;`,
      // Inverse-scale the normal so squashed shapes light correctly.
      normal: 'vec3 objectNormal = spin(normalize(vec3(normal.x / aPlace.w, normal.y / aLook.w, normal.z / aPlace.w)));',
      position: SOLID_POSITION,
      fragmentPars: `${LOOK_GLSL} uniform sampler2D uNoise; uniform float uWet, uTime; varying float vKind; vec3 gShine = vec3(0.0); ${SURFACE_GLSL}`,
      bumpy: true,
      glow: 'outgoingLight += gShine;',
      color: /* glsl */ `
        ditherFade();
        vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix);
        float far = distance(vWorld, cameraPosition);
        float mid = texture2D(uNoise, vWorld.xz * 0.05).g;
        if (vKind < ${Kind.rock}.5) {
          float tone = triTex(uCliff, vWorld * 0.31, wn, 1.0, 1.0);
          float grain = far < 40.0 ? triTex(uPebbles, vWorld * 0.9, wn, 0.25, 0.5) : 1.0;
          vec3 stone = mix(vec3(0.19, 0.185, 0.17), vec3(0.31, 0.28, 0.23), mid) * tone * mix(1.0, grain, 0.35);
          float moss = smoothstep(0.0, 0.32, wn.y + (mid - 0.5) * 0.9 + (tone - 1.0) * 0.25 - mix(0.98, -0.25, vTint));
          moss *= step(vTint, 1.5) * smoothstep(${(WATER_Y + 0.1).toFixed(2)}, ${(WATER_Y + 0.6).toFixed(2)}, vWorld.y);
          if (moss > 0.01) {
            gBump *= 1.0 - moss * 0.75;
            float soft = triTex(uMoss, vWorld * 0.42, wn, moss, 0.9);
            stone = mix(stone, vec3(0.092, 0.122, 0.02) * (0.15 + soft * 0.95) * (0.75 + 0.5 * wn.y), moss);
          }
          // Dark, glossy waterline.
          if (vTint > 1.5) stone = vec3(0.07, 0.058, 0.06) * tone * mix(1.0, grain, 0.5);
          gRough = mix(mix(0.9 - 0.12 * tone, 1.0, moss), 0.25, max(uWet * 0.6, 1.0 - smoothstep(-2.95, -2.72, vWorld.y)));
          diffuseColor.rgb = stone * (1.0 - 0.55 * max(uWet * 0.6, 1.0 - smoothstep(${(WATER_Y + 0.05).toFixed(2)}, ${(WATER_Y + 0.28).toFixed(2)}, vWorld.y)));
        } else if (vKind > ${Kind.block}.5) {
          float tone = triTex(uCliff, vWorld * vec3(0.5, 0.35, 0.5), wn, 0.6, 0.5);
          float lit = diffuseColor.r;
          if (vKind > ${Kind.mine}.5) {
            vec3 stone = (vTint > 5.5 ? vec3(0.46, 0.32, 0.2) : vTint > 4.5 ? vec3(0.3, 0.34, 0.38) : vTint > 3.5 ? vec3(0.13, 0.11, 0.115) : vec3(0.3, 0.29, 0.26)) * (0.55 + 0.55 * tone);
            if (vTint < 1.0) stone = mix(stone, vec3(0.07, 0.1, 0.03), smoothstep(0.35, 0.7, mid + wn.y * 0.35 - 0.15) * 0.7);
            bool log_ = abs(vKind - ${Kind.log}.0) < 0.5;
            if (log_) stone = mix(vec3(0.085, 0.06, 0.042), vec3(0.21, 0.155, 0.105), tone * 0.5) * (vTint > 3.5 && vTint < 4.5 ? vec3(0.5, 0.42, 0.45) : vec3(1.0));
            if (log_ && vTint < 1.0) stone = mix(stone, vec3(0.07, 0.1, 0.03), smoothstep(0.3, 0.7, wn.y + mid * 0.5 - 0.3) * 0.75);
            if (vTint > 4.5 && vTint < 5.5) stone = mix(stone, vec3(0.8, 0.86, 0.92), smoothstep(0.5, 0.8, wn.y + (mid - 0.5) * 0.4));
            // In the lands of power the old inlay still glows, and elsewhere a little of it at night.
            if (vKind > ${Kind.stele}.5) gShine = step(0.5, diffuseColor.g) * (vTint > 3.5 && vTint < 4.5 ? vec3(1.0, 0.13, 0.05) : vTint > 4.5 && vTint < 5.5 ? vec3(0.1, 0.6, 1.0) : vec3(0.75, 0.5, 0.14)) * (0.55 + 0.45 * sin(uTime * 0.8 + vWorld.x * 0.35 + vWorld.z * 0.3)) * mix(1.0, vTint > 3.5 && vTint < 5.5 ? 0.45 : 0.06, uDay);
            // Gold once filled the signs.
            float black = log_ ? 0.0 : step(0.5, diffuseColor.b);
            diffuseColor.rgb = mix(mix(stone * lit, vec3(0.62, 0.43, 0.16) * (0.6 + tone * 0.5), step(0.5, diffuseColor.g)), vec3(0.008), black);
            gRough = 0.85;
          } else if (vKind > ${Kind.mammoth}.5) {
            vec3 stone = vec3(0.07, 0.058, 0.06) * tone;
            vec3 wood = vec3(0.17, 0.115, 0.07) * (0.6 + 0.5 * tone);
            vec3 c = mix(lit < 0.5 ? vec3(0.03, 0.025, 0.034) * (1.0 + 2.0 * step(0.9, tone)) : stone, wood, step(0.5, diffuseColor.g) * step(0.5, lit));
            gRough = lit < 0.5 ? 0.25 : 0.9;
            diffuseColor.rgb = mix(c, vec3(0.006), step(0.5, diffuseColor.b));
          } else {
            // Old bone: pale on top, stained by what it lay in from below; frost settles on it in the ice.
            bool icy = vTint > 4.5;
            vec3 bone = mix(vec3(0.34, 0.285, 0.2), vec3(0.6, 0.55, 0.43), clamp(tone * 0.7 + mid * 0.4 - 0.2, 0.0, 1.0));
            bone = mix(icy ? bone * vec3(0.72, 0.86, 1.0) : bone * vec3(0.42, 0.35, 0.33), bone, smoothstep(-0.7, 0.45, wn.y + (mid - 0.5) * 0.7));
            if (icy) bone = mix(bone, vec3(0.8, 0.86, 0.92), smoothstep(0.55, 0.85, wn.y + (mid - 0.5) * 0.6) * 0.8);
            diffuseColor.rgb = bone * lit;
            gRough = 0.8;
          }
        } else if (vKind > ${Kind.shard}.5) {
          // Eternal Ice: deep and clear inside, bright along its worn edges, with light caught in the cracks.
          float tone = triTex(uCliff, vWorld * vec3(0.16, 0.07, 0.16), wn, 0.35, 0.5);
          float crack = smoothstep(0.07, 0.0, abs(texture2D(uNoise, vec2(vWorld.x * 0.7 + vWorld.z, vWorld.y * 0.8) * 0.06).r - 0.5));
          float rim = pow(1.0 - abs(dot(wn, normalize(cameraPosition - vWorld))), 2.0);
          vec3 deep = mix(vec3(0.05, 0.3, 0.52), vec3(0.2, 0.62, 0.84), tone * 0.7);
          diffuseColor.rgb = mix(deep, vec3(0.78, 0.96, 1.0), clamp(rim * 0.8 + crack * 0.4 + smoothstep(0.6, 1.0, wn.y) * 0.35, 0.0, 1.0));
          gRough = 0.12;
        } else if (vKind > ${Kind.isle}.5) {
          // Ice is blue where it is thick, white with frost on its edges; volcanic glass is black and keeps some heat at its foot.
          float tone = triTex(uCliff, vWorld * vec3(0.21, 0.09, 0.21), wn, 1.0, 0.5);
          float vein = smoothstep(0.1, 0.0, abs(texture2D(uNoise, vec2(vWorld.x + vWorld.z, vWorld.y * 0.6) * 0.045).r - 0.5));
          vec3 ice = mix(vec3(0.38, 0.68, 0.82), vec3(0.86, 0.97, 1.0), clamp(tone * 0.6 + wn.y * 0.7 - 0.15, 0.0, 1.0)) + vein * 0.14;
          vec3 glass = vec3(0.05, 0.042, 0.046) * tone * (1.0 + 0.9 * step(0.62, tone * 0.6 + wn.y * 0.4));
          diffuseColor.rgb = vTint > 2.5 ? mix(ice, vec3(0.8, 0.85, 0.9), smoothstep(0.3, 0.6, wn.y + mid * 0.3)) : glass;
          gRough = vTint > 2.5 ? 0.3 : 0.38;
        } else {
          float big = triTex(uCliff, vWorld * vec3(0.028, 0.02, 0.028), wn, 1.0, 1.0);
          float small = far < 200.0 ? triTex(uCliff, vWorld * vec3(0.11, 0.08, 0.11), wn, 1.0, 0.7) : 1.0;
          float streak = texture2D(uNoise, vec2((vWorld.x + vWorld.z) * 0.017, vWorld.y * 0.003)).r;
          vec3 stone = mix(vec3(0.15, 0.148, 0.138), vec3(0.56, 0.42, 0.27), smoothstep(0.42, 0.66, streak));
          stone *= big * big * mix(1.0, small, 0.7);
          float canopy = texture2D(uNoise, vWorld.xz * 0.06).r * 0.65 + texture2D(uNoise, vWorld.xz * 0.17).g * 0.35;
          vec3 wood = vec3(0.035, 0.068, 0.02) * (0.3 + canopy * 1.7);
          diffuseColor.rgb = mix(stone, wood, clamp(diffuseColor.g + smoothstep(0.3, 0.6, wn.y + mid * 0.5 - 0.2), 0.0, 1.0));
          // For towers the tint channel is the desert weight: limestone turns to sandstone. 2 means black volcanic glass.
          if (vKind < ${Kind.tower}.5) diffuseColor.rgb = vTint > 1.5 ? dot(stone, vec3(0.33)) * vec3(0.2, 0.165, 0.175) : mix(diffuseColor.rgb, dot(stone, vec3(0.5)) * vec3(1.75, 1.05, 0.62), vTint);
        }`,
    }, 0.3);
  }

  private solidDepth(lod: Vector4): MeshDepthMaterial {
    return patchMaterial(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }), {
      key: 'solid-depth', uniforms: { uLod: { value: lod } },
      vertexPars: `${INSTANCE_GLSL} varying float vKind;`, position: SOLID_POSITION,
    });
  }

  private impostorMaterial(map: Texture, lod: Vector4): MeshLambertMaterial {
    const sizes = PLANT_SIZE.map(([w, h]) => new Vector2(w, h));
    return patchMaterial(new MeshLambertMaterial(), {
      key: 'impostor',
      uniforms: { uLod: { value: lod }, uSizes: { value: sizes }, uImpostors: { value: map } },
      vertexPars: `${INSTANCE_GLSL}
        uniform vec2 uSizes[${Kind.rock}];
        varying vec2 vCell;`,
      normal: /* glsl */ `
        vec2 toCam = normalize(cameraPosition.xz - aPlace.xz);
        vec3 side = vec3(toCam.y, 0.0, -toCam.x);
        vec3 objectNormal = normalize(side * position.x * 1.7 + vec3(0.0, position.y * 0.9, 0.0) + vec3(toCam.x, 0.0, toCam.y) * 0.6);`,
      position: /* glsl */ `
        vec2 frame = uSizes[int(aLook.z + 0.5)] * aPlace.w;
        transformed = aPlace.xyz + side * position.x * frame.x + vec3(0.0, position.y * frame.y, 0.0);
        vCell = vec2((aLook.z + position.x + 0.5) / ${Kind.rock}.0, position.y);
        lodFade(aPlace.xyz);`,
      fragmentPars: `${LOOK_GLSL}
        uniform sampler2D uImpostors, uNoise;
        varying vec2 vCell;`,
      leafy: true,
      glow: BLOOM_FILL,
      color: /* glsl */ `
        ditherFade();
        vec4 tex = texture2D(uImpostors, vCell);
        if (tex.a < 0.35) discard;
        diffuseColor.rgb = snowed(tex.rgb * tex.rgb * shadeOf(), texture2D(uNoise, vWorld.xz * 0.11 + vWorld.y * 0.19).r);`,
    });
  }
}

/** Light bounces between pale petals, so blossom stays rosy in its own shade. */
const BLOOM_FILL = 'outgoingLight += vBloom * diffuseColor.rgb * (vTint > 1.5 ? vec3(0.1, 0.13, 0.16) : vec3(0.2, 0.09, 0.09)) * uDay;';
const PLANT_VERTEX = `${INSTANCE_GLSL}\n${WIND_GLSL}\nattribute float aSway; uniform vec4 uFall;`;
const PLANT_POSITION = /* glsl */ `
  transformed = spin(position) * aPlace.w;
  // The one tree that is being felled tips over its foot.
  if (uFall.w != 0.0 && distance(aPlace.xz, uFall.xy) < 0.03) {
    vec3 to = vec3(sin(uFall.z), 0.0, cos(uFall.z));
    float along = dot(transformed, to);
    vec2 tip = vec2(along * cos(uFall.w) + transformed.y * sin(uFall.w), transformed.y * cos(uFall.w) - along * sin(uFall.w));
    transformed += to * (tip.x - along) + vec3(0.0, tip.y - transformed.y, 0.0);
  }
  transformed += aPlace.xyz;
  transformed.xz += windAt(aPlace.xz + position.xz * 0.6) * aSway * aPlace.w;
  lodFade(aPlace.xyz);`;
const SOLID_POSITION = /* glsl */ `
  transformed = spin(position * vec3(aPlace.w, aLook.w, aPlace.w)) + aPlace.xyz;
  vKind = aLook.z;
  lodFade(aPlace.xyz);`;
/** Mipmaps average alpha away; boosting it keeps distant foliage as dense as near foliage. */
const MIP_ALPHA = /* glsl */ `
  vec2 texel = vMapUv * vec2(${ATLAS_SIZE.map((v) => v.toFixed(1)).join(', ')});
  float mip = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
  diffuseColor.a *= 1.0 + mip * 0.16;
  // Bark shares the atlas through one white corner: furrows along the trunk, moss on its weather side.
  if (vMapUv.x > 0.98 && vMapUv.y > 0.95) {
    float furrow = texture2D(uNoise, vec2(atan(vNormal.x, vNormal.z) * 0.5, vWorld.y * 0.07) * 1.6).r;
    float patch_ = texture2D(uNoise, vWorld.xz * 0.3 + vWorld.y * 0.13).g;
    // None grows on burnt wood.
    float trunk_ = diffuseColor.r;
    diffuseColor.rgb *= 0.3 + smoothstep(0.3, 0.68, furrow) * 1.15;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.1, 0.02), smoothstep(0.52, 0.66, patch_) * 0.7 * step(0.05, trunk_));
  }`;

function globalProps(): Float32Array {
  const rng = createRng(77);
  const out: number[] = [...towers()];
  for (const o of ISLES) {
    out.push(o.x, o.y, o.z, o.radius, rng() * 6.28, 0.5, Kind.isle, o.radius * 1.15);
  }
  return new Float32Array(out);
}

/** Renders each plant once into a strip of cells. Colours are stored as square roots. */
function bakeImpostors(renderer: WebGLRenderer, atlas: Texture, plants: BufferGeometry[]): Texture {
  const w = 256;
  const h = 384;
  const target = new WebGLRenderTarget(w * plants.length, h, {
    generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
  });
  target.texture.anisotropy = 4;
  const mat = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { map: { value: atlas } },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec2 vUv;
      varying vec3 vC;
      void main() {
        vUv = uv;
        vC = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      varying vec2 vUv;
      varying vec3 vC;
      void main() {
        vec4 t = texture2D(map, vUv);
        if (t.a < 0.4) discard;
        gl_FragColor = vec4(sqrt(t.rgb * vC), 1.0);
      }`,
  });
  // Foliage colour at zero alpha prevents dark outlines in the mipmaps. It has to be drawn:
  // the renderer premultiplies clear colours, which would turn it black.
  const backdrop = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { fill: { value: new Color() } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform vec3 fill; void main() { gl_FragColor = vec4(fill, 0.0); }',
  });
  const clear = [new Color(0.8, 0.68, 0.7), new Color(0.34, 0.45, 0.22), new Color(0.22, 0.34, 0.2), new Color(0.44, 0.55, 0.26), new Color(0.32, 0.42, 0.22), new Color(0.88, 0.6, 0.7), new Color(0.88, 0.6, 0.7), new Color(0.36, 0.46, 0.2), new Color(0.44, 0.46, 0.24), new Color(0.2, 0.17, 0.16)];
  const autoClear = renderer.autoClear;
  renderer.autoClear = true;
  target.scissorTest = true;
  plants.forEach((geo, i) => {
    const [sw, sh] = PLANT_SIZE[i]!;
    const cam = new OrthographicCamera(-sw / 2, sw / 2, sh, 0, 0.1, 60);
    cam.position.set(0, 0, 30);
    const scene = new Scene();
    const mesh = new Mesh(geo, mat);
    mesh.frustumCulled = false;
    const back = new Mesh(new PlaneGeometry(2, 2), backdrop);
    back.frustumCulled = false;
    back.renderOrder = -1;
    scene.add(back, mesh);
    target.viewport.set(i * w, 0, w, h);
    target.scissor.set(i * w, 0, w, h);
    backdrop.uniforms.fill!.value = clear[i];
    renderer.setRenderTarget(target);
    renderer.render(scene, cam);
  });
  renderer.setRenderTarget(null);
  renderer.autoClear = autoClear;
  mat.dispose();
  backdrop.dispose();
  return target.texture;
}
