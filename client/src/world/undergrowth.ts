import { PAVILION, WATER_Y, cragTop, createRng, hash2, lerp, noise, pathDistance, sakuraWeight, smoothstep, biomeAt, frostAt, newBiome } from '@reincarnate/shared';
import {
  BufferAttribute, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshLambertMaterial, type Texture, type Vector3,
} from 'three';
import type { QualityPreset } from '../core/quality';
import { MIN_TILE, type Terrain } from './terrain';
import { ATLAS, ATLAS_SIZE, type Rect } from './textures';
import { SEG } from './tile';
import { WIND_GLSL, patchMaterial } from './uniforms';

const CELL = 16;
/** Values per plant: x, y, z, size, turn, tone. */
const STRIDE = 6;
const KINDS = ['fern', 'azalea', 'iris', 'ivy'] as const;
type Kind = (typeof KINDS)[number];
const CAPACITY = 1400;

const biome = newBiome();

/** Ferns, flowering shrubs, irises by the water and creepers on rock walls, close to the camera only. */
export class Undergrowth {
  readonly group = new Group();
  private readonly cells = new Map<string, Record<Kind, number[]>>();
  private readonly meshes: Record<Kind, Mesh<InstancedBufferGeometry>>;
  private readonly reach = { value: 30 };
  private density = 60;
  private at = '';
  /** Where nothing grows, because somebody built there. */
  bare: ((x: number, z: number) => boolean) | null = null;

  constructor(private readonly terrain: Terrain, atlas: Texture) {
    const mat = patchMaterial(new MeshLambertMaterial({ map: atlas, side: DoubleSide, alphaTest: 0.4 }), {
      key: 'undergrowth',
      uniforms: { uReach: this.reach },
      vertexPars: `attribute vec4 aPlace; attribute vec2 aLook; attribute float aSway; uniform float uReach; varying float vTone, vFoot;\n${WIND_GLSL}`,
      normal: 'float s_ = sin(aLook.x), c_ = cos(aLook.x); vec3 objectNormal = vec3(c_ * normal.x + s_ * normal.z, normal.y, c_ * normal.z - s_ * normal.x);',
      position: /* glsl */ `
        transformed = vec3(c_ * position.x + s_ * position.z, position.y, c_ * position.z - s_ * position.x);
        // Shrinks at the far edge, and right in front of the lens where it would hide the view.
        float away = distance(aPlace.xz, cameraPosition.xz);
        transformed *= aPlace.w * smoothstep(1.0, 0.82, away / uReach) * smoothstep(1.6, 4.5, away);
        transformed += aPlace.xyz;
        transformed.xz += windAt(aPlace.xz + position.xz) * aSway * aPlace.w;
        vTone = aLook.y;
        vFoot = aSway;`,
      fragmentPars: 'varying float vTone, vFoot;',
      leafy: true,
      color: /* glsl */ `
        vec2 texel = vMapUv * vec2(${ATLAS_SIZE.map((v) => v.toFixed(1)).join(', ')});
        diffuseColor.a *= 1.0 + 0.2 * max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
        vec3 leaf = mix(vec3(0.1, 0.17, 0.04), vec3(0.2, 0.26, 0.06), vTone);
        // Fine fronds would fill in solid once their texture shrinks.
        if (vMapUv.y < 0.5 && vMapUv.x < 0.25) diffuseColor.a *= 0.7;
        // Ferns and creepers are grey in the atlas; flowers bring their own colours.
        float grey = vMapUv.y < 0.5 ? step(vMapUv.x, 0.75) : step(0.75, vMapUv.x);
        diffuseColor.rgb *= mix(vec3(0.75, 0.78, 0.7), leaf * 0.95, grey) * mix(0.55, 1.1, smoothstep(0.0, 0.08, vFoot));`,
    });
    const make = (g: InstancedBufferGeometry): Mesh<InstancedBufferGeometry> => {
      g.setAttribute('aPlace', new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(DynamicDrawUsage));
      g.setAttribute('aLook', new InstancedBufferAttribute(new Float32Array(CAPACITY * 2), 2).setUsage(DynamicDrawUsage));
      g.instanceCount = 0;
      const m = new Mesh(g, mat);
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.receiveShadow = true;
      this.group.add(m);
      return m;
    };
    this.meshes = { fern: make(fern()), azalea: make(azalea()), iris: make(iris()), ivy: make(ivy()) };
  }

  applyQuality(q: QualityPreset): void {
    this.reach.value = q.grassRadius * 0.95;
    this.density = Math.round(28 + q.grassDensity * 6);
    this.cells.clear();
    this.at = '';
  }

  update(cam: Vector3): void {
    const cx = Math.floor(cam.x / CELL);
    const cz = Math.floor(cam.z / CELL);
    const r = Math.ceil(this.reach.value / CELL);
    let fresh = false;
    for (let j = -r; j <= r && !fresh; j++) for (let i = -r; i <= r && !fresh; i++) fresh = this.fill(cx + i, cz + j);
    const at = `${cx},${cz}`;
    if (!fresh && at === this.at) return;
    this.at = at;
    const n: Record<Kind, number> = { fern: 0, azalea: 0, iris: 0, ivy: 0 };
    for (const [key, cell] of this.cells) {
      const [ix, iz] = key.split(',').map(Number) as [number, number];
      if (Math.max(Math.abs(ix - cx), Math.abs(iz - cz)) > r) {
        if (Math.max(Math.abs(ix - cx), Math.abs(iz - cz)) > r + 2) this.cells.delete(key);
        continue;
      }
      for (const k of KINDS) {
        const g = this.meshes[k].geometry;
        const place = g.getAttribute('aPlace').array as Float32Array;
        const look = g.getAttribute('aLook').array as Float32Array;
        const list = cell[k];
        for (let i = 0; i < list.length && n[k] < CAPACITY; i += STRIDE, n[k]++) {
          for (let c = 0; c < 4; c++) place[n[k] * 4 + c] = list[i + c]!;
          for (let c = 0; c < 2; c++) look[n[k] * 2 + c] = list[i + 4 + c]!;
        }
      }
    }
    for (const k of KINDS) {
      const m = this.meshes[k];
      m.geometry.instanceCount = n[k];
      m.visible = n[k] > 0;
      m.geometry.getAttribute('aPlace').needsUpdate = m.geometry.getAttribute('aLook').needsUpdate = true;
    }
  }

  /** Plants the cells around a place again. */
  renew(x: number, z: number, reach: number): void {
    for (const key of [...this.cells.keys()]) {
      const [ix, iz] = key.split(',').map(Number) as [number, number];
      if (Math.max(Math.abs((ix + 0.5) * CELL - x), Math.abs((iz + 0.5) * CELL - z)) > CELL / 2 + reach) continue;
      this.cells.delete(key);
      this.fill(ix, iz);
    }
    this.at = '';
  }

  /** Plants one cell from its terrain tile. Returns true when it did. */
  private fill(ix: number, iz: number): boolean {
    const key = `${ix},${iz}`;
    if (this.cells.has(key)) return false;
    const per = MIN_TILE / CELL;
    const [tx, tz] = [Math.floor(ix / per), Math.floor(iz / per)];
    const tile = this.terrain.tileAt(tx, tz);
    if (!tile) return false;
    const out: Record<Kind, number[]> = { fern: [], azalea: [], iris: [], ivy: [] };
    const rng = createRng(Math.floor(hash2(ix, iz, 733) * 2 ** 32));
    const step = MIN_TILE / SEG;
    const row = SEG + 1;
    for (let i = 0; i < this.density * 2; i++) {
      const x = (ix + rng()) * CELL;
      const z = (iz + rng()) * CELL;
      const [pick, size, turn, tone] = [rng(), rng(), rng() * 6.283, rng()];
      const gx = Math.min(SEG - 0.001, Math.max(0, (x - tx * MIN_TILE) / step));
      const gz = Math.min(SEG - 0.001, Math.max(0, (z - tz * MIN_TILE) / step));
      const a = Math.floor(gz) * row + Math.floor(gx);
      const [u, v] = [gx % 1, gz % 1];
      // Weights of the exact triangle drawn by the terrain mesh.
      const lower = u + v <= 1;
      const mix = (arr: ArrayLike<number>, stride: number, o: number) =>
        arr[(lower ? a : a + row + 1) * stride + o]! * (lower ? 1 - u - v : u + v - 1) + arr[(a + 1) * stride + o]! * (lower ? u : 1 - v) + arr[(a + row) * stride + o]! * (lower ? v : 1 - u);
      const y = mix(tile.position, 3, 1);
      const up = mix(tile.normal, 4, 1) / 127;
      if (y < WATER_Y + 0.12 || pathDistance(x, z) < 1.5 || Math.hypot(x - PAVILION.x, z - PAVILION.z) < 3.8 || cragTop(x, z) > y || this.bare?.(x, z)) continue;
      // The arrival spot stays open.
      if (Math.hypot(x - 2, z + 6) < 6.5) continue;
      if (up < 0.66) {
        // Creepers hang flat against the wall, facing out of it.
        // Nothing green clings to rock in dry or frozen country.
        const b = biomeAt(x, z, biome);
        if (pick < 0.85 && b.desert + b.steppe + b.alpine + b.demon + b.ice < 0.35 && Math.hypot(x + 14, z + 24) > 32) out.ivy.push(x, y, z, 1.1 + size * 1.3, Math.atan2(mix(tile.normal, 4, 0), mix(tile.normal, 4, 2)), tone);
        continue;
      }
      const grow = mix(tile.color, 4, 3) / 255;
      const shore = smoothstep(WATER_Y + 1.5, WATER_Y + 0.5, y);
      const drift = noise(x / 8, z / 8, 734);
      // Irises root in the mud of quiet shallows, never in the splash of the falls. Ferns love exactly that.
      const spray = smoothstep(17, 7, Math.hypot(x + 10, z + 22));
      if (shore > 0.3 && spray < 0.1 && grow > 0.07 && pick < 0.22 && drift > 0.1) out.iris.push(x, y - 0.05, z, 0.36 + size * 0.34, turn, tone);
      else if (grow < 0.3 || pick > 0.02 + spray * 0.3 + Math.max(0, drift - 0.3) * 0.6) continue;
      else if (noise(x / 13, z / 13, 735) > lerp(2, 0.02, sakuraWeight(x, z))) out.azalea.push(x, y - 0.1, z, 0.5 + size * size * 0.7, turn, tone);
      else if (frostAt(x, z) < 0.02 && biomeAt(x, z, biome).alpine < 0.5) out.fern.push(x, y - 0.04, z, 0.4 + size * 0.55, turn, tone);
    }
    this.cells.set(key, out);
    return true;
  }
}

class Cards {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly sway: number[] = [];
  private readonly idx: number[] = [];

  /** A strip through pairs of points; the texture's u or v axis runs along it. */
  strip(pairs: readonly (readonly [readonly [number, number, number], readonly [number, number, number]])[], rect: Rect, along: 'u' | 'v', normal: readonly [number, number, number], flip = false): void {
    const base = this.pos.length / 3;
    pairs.forEach((pair, i) => {
      const t = i / (pairs.length - 1);
      pair.forEach((p, s) => {
        this.pos.push(...p);
        this.nor.push(...normal);
        const [u, v] = along === 'u' ? [t, s] : [s, flip ? 1 - t : t];
        this.uv.push(rect[0] + u * rect[2], rect[1] + v * rect[3]);
        this.sway.push(flip ? 0.05 : 0.015 + t * 0.1);
      });
      if (i === 0) return;
      const k = base + i * 2;
      this.idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
    });
  }

  build(): InstancedBufferGeometry {
    const g = new InstancedBufferGeometry();
    for (const [name, list, n] of [['position', this.pos, 3], ['normal', this.nor, 3], ['uv', this.uv, 2], ['aSway', this.sway, 1]] as const) {
      g.setAttribute(name, new BufferAttribute(new Float32Array(list), n));
    }
    g.setIndex(this.idx);
    return g;
  }
}

/** Fronds arch up and out from one crown. */
function fern(): InstancedBufferGeometry {
  const b = new Cards();
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const rise = 0.55 + (i % 3) * 0.16;
    const pairs = [0, 0.5, 1].map((t) => {
      const r = 0.05 + t * (1.05 - rise * 0.25);
      const y = rise * Math.sin(t * 2.2);
      const w = 0.22;
      return [[c * r - s * w, y, s * r + c * w], [c * r + s * w, y, s * r - c * w]] as const;
    });
    b.strip(pairs, ATLAS.fern, 'u', [c * 0.35, 0.9, s * 0.35]);
  }
  return b.build();
}

/** A low dome of leaves and flower heads. */
function azalea(): InstancedBufferGeometry {
  const b = new Cards();
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const q = i / 9;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const r = 0.16 + q * 0.3;
    const y = 0.66 - q * 0.34;
    // Each card leans back against the dome.
    const lean = 0.25 + q * 0.9;
    const [ux, uy, uz] = [-c * Math.cos(lean) * 0.42, Math.sin(lean) * 0.42, -s * Math.cos(lean) * 0.42];
    const [vx, vz] = [-s * 0.45, c * 0.45];
    const at = (k: number): readonly [readonly [number, number, number], readonly [number, number, number]] =>
      [[c * r + ux * k - vx, y + uy * k, s * r + uz * k - vz], [c * r + ux * k + vx, y + uy * k, s * r + uz * k + vz]];
    b.strip([at(-1), at(1)], ATLAS.azalea, 'v', [c * 0.6 * q, 0.85, s * 0.6 * q]);
  }
  return b.build();
}

function iris(): InstancedBufferGeometry {
  const b = new Cards();
  for (let i = 0; i < 3; i++) {
    const [c, s] = [Math.cos(i * 1.05) * 0.5, Math.sin(i * 1.05) * 0.5];
    b.strip([[[-c, 0, -s], [c, 0, s]], [[-c, 1.15, -s], [c, 1.15, s]]], ATLAS.iris, 'v', [0, 0.95, 0.2]);
  }
  return b.build();
}

/** Two overlapping curtains against a wall that faces +z. */
function ivy(): InstancedBufferGeometry {
  const b = new Cards();
  for (const [x, z, h] of [[-0.25, 0.1, 1.3], [0.35, 0.2, 1]] as const) {
    b.strip([[[x - 0.5, 0.5, z - 0.16], [x + 0.5, 0.5, z - 0.16]], [[x - 0.5, 0.5 - h, z + 0.34], [x + 0.5, 0.5 - h, z + 0.34]]], ATLAS.ivy, 'v', [0, 0.5, 0.85], true);
  }
  return b.build();
}
