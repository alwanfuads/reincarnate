import { PAVILION, brookAt, WATER_Y, builtUp, cragTop, lavaAt, riftAt, createRng, hash2, lerp, noise, pathDistance, sakuraWeight, smoothstep, biomeAt, frostAt, newBiome } from '@reincarnate/shared';
import {
  BufferAttribute, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshLambertMaterial, type Texture, type Vector3,
} from 'three';
import type { QualityPreset } from '../core/quality';
import { MIN_TILE, type Terrain } from './terrain';
import { ATLAS, ATLAS_SIZE, SOLID_UV, type Rect } from './textures';
import { SEG } from './tile';
import { WIND_GLSL, patchMaterial } from './uniforms';

const CELL = 16;
/** Values per plant: x, y, z, size, turn, tone. */
const STRIDE = 6;
const KINDS = ['fern', 'azalea', 'iris', 'ivy', 'thorn', 'rime', 'herb', 'grit'] as const;
/** What needs no leaf texture carries its colour in the tone: this much is added for brushwood, charred brushwood, rime, and herbs full of spirit (blue, then red), then stones (grey, black, pale). */
const HUE = { brush: 2, char: 4, rime: 6, herb: 8, ember: 10, stone: 12, slag: 14, sand: 16 } as const;
type Kind = (typeof KINDS)[number];
const CAPACITY = 1400;

const biome = newBiome();

/** Ferns, flowering shrubs, irises by the water, creepers on rock walls, and what little grows or lies where it is dry, burnt or frozen. Close to the camera only. */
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
      fragmentPars: 'varying float vTone, vFoot; uniform float uTime, uDay;',
      glow: `if (vTone > ${HUE.herb}.0 && vTone < ${HUE.stone}.0) outgoingLight += (vTone < ${HUE.ember}.0 ? vec3(0.08, 0.55, 0.75) : vec3(1.0, 0.12, 0.05)) * smoothstep(0.03, 0.085, vFoot) * (0.7 + 0.3 * sin(uTime * 1.1 + vTone * 40.0)) * mix(1.5, 0.5, uDay);`,
      leafy: true,
      color: /* glsl */ `
        vec2 texel = vMapUv * vec2(${ATLAS_SIZE.map((v) => v.toFixed(1)).join(', ')});
        diffuseColor.a *= 1.0 + 0.2 * max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
        vec3 leaf = mix(vec3(0.1, 0.17, 0.04), vec3(0.2, 0.26, 0.06), vTone);
        // Fine fronds would fill in solid once their texture shrinks.
        if (vMapUv.y < 0.5 && vMapUv.x < 0.25) diffuseColor.a *= 0.7;
        // Ferns and creepers are grey in the atlas; flowers bring their own colours.
        float grey = vMapUv.y < 0.5 ? step(vMapUv.x, 0.75) : step(0.75, vMapUv.x);
        if (vTone > 1.5) {
          float own = fract(vTone * 0.5) * 2.0;
          diffuseColor.rgb = vTone < ${HUE.char}.0 ? mix(vec3(0.16, 0.115, 0.06), vec3(0.34, 0.29, 0.13), own * 0.5 + vFoot * 4.0)
            : vTone < ${HUE.rime}.0 ? mix(vec3(0.035, 0.026, 0.028), vec3(0.2, 0.05, 0.035), vFoot * 7.0)
            : vTone < ${HUE.herb}.0 ? mix(vec3(0.3, 0.5, 0.62), vec3(0.8, 0.9, 0.96), smoothstep(0.0, 0.08, vFoot))
            : vTone < ${HUE.stone}.0 ? (vTone < ${HUE.ember}.0 ? mix(vec3(0.03, 0.12, 0.08), vec3(0.2, 0.7, 0.8), smoothstep(0.05, 0.09, vFoot)) : mix(vec3(0.05, 0.02, 0.02), vec3(0.8, 0.12, 0.08), smoothstep(0.05, 0.09, vFoot)))
            : (vTone < ${HUE.slag}.0 ? vec3(0.24, 0.23, 0.21) : vTone < ${HUE.sand}.0 ? vec3(0.07, 0.058, 0.06) : vec3(0.42, 0.31, 0.2)) * (0.75 + own * 0.45);
        } else diffuseColor.rgb *= mix(vec3(0.75, 0.78, 0.7), leaf * 0.95, grey) * mix(0.55, 1.1, smoothstep(0.0, 0.08, vFoot));`,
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
    this.meshes = { fern: make(fern()), azalea: make(azalea()), iris: make(iris()), ivy: make(ivy()), thorn: make(thorn()), rime: make(rime()), herb: make(herb()), grit: make(grit()) };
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
    const n: Record<Kind, number> = { fern: 0, azalea: 0, iris: 0, ivy: 0, thorn: 0, rime: 0, herb: 0, grit: 0 };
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
    const out: Record<Kind, number[]> = { fern: [], azalea: [], iris: [], ivy: [], thorn: [], rime: [], herb: [], grit: [] };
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
      if (y < WATER_Y + 0.12 || pathDistance(x, z) < 1.5 || Math.hypot(x - PAVILION.x, z - PAVILION.z) < 3.8 || cragTop(x, z) > y || brookAt(x, z) > y || this.bare?.(x, z)) continue;
      // The arrival spot stays open.
      if (Math.hypot(x - 2, z + 6) < 6.5) continue;
      if (up < 0.66) {
        // Creepers hang flat against the wall, facing out of it.
        // Nothing green clings to rock in dry or frozen country.
        const b = biomeAt(x, z, biome);
        if (pick < 0.85 && b.desert + b.steppe + b.alpine + b.demon + b.ice < 0.35 && Math.hypot(x + 14, z + 24) > 32) out.ivy.push(x, y, z, 1.1 + size * 1.3, Math.atan2(mix(tile.normal, 4, 0), mix(tile.normal, 4, 2)), tone);
        continue;
      }
      const b = biomeAt(x, z, biome);
      const harsh = b.desert + b.steppe + b.savanna + b.alpine + b.demon + b.ice;
      if (y > WATER_Y + 1 && !builtUp(x, z) && lavaAt(x, z) === 0 && riftAt(x, z) === 0) {
        // Stones gather in spreads, below slopes most of all.
        const spread = smoothstep(0.12, 0.6, noise(x / 10, z / 10, 736)) + (1 - up) * 1.4;
        if (pick > 1 - (harsh > 0.4 ? 0.02 + spread * 0.1 : spread * 0.035)) {
          out.grit.push(x, y - 0.03, z, 0.22 + size ** 3 * 0.75, turn, (b.demon > 0.4 ? HUE.slag : b.desert > 0.4 ? HUE.sand : HUE.stone) + tone);
          continue;
        }
        // Herbs that drink spirit from the ground grow in small rings, in every land.
        if (pick > 0.5 && pick < 0.56 && noise(x / 7, z / 7, 737) > (harsh > 0.4 ? 0.52 : 0.62)) {
          out.herb.push(x, y - 0.02, z, 0.3 + size * 0.3, turn, (b.demon > 0.4 ? HUE.ember : HUE.herb) + tone);
          continue;
        }
        if (harsh > 0.4) {
          const thick = smoothstep(-0.15, 0.55, noise(x / 17, z / 17, 738));
          const much = b.demon > 0.4 ? 0.05 + thick * 0.16 : b.ice > 0.4 ? 0.02 + thick * 0.2 : b.desert > 0.4 ? thick * 0.07 : 0.01 + thick * 0.1;
          if (pick < much) {
            if (b.ice > 0.4) out.rime.push(x, y - 0.03, z, 0.28 + size * size * 0.55, turn, HUE.rime + tone);
            else out.thorn.push(x, y - 0.04, z, 0.4 + size * size * 0.85, turn, (b.demon > 0.4 ? HUE.char : HUE.brush) + tone);
            continue;
          }
        }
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
  strip(pairs: readonly (readonly [readonly [number, number, number], readonly [number, number, number]])[], rect: Rect, along: 'u' | 'v', normal: readonly [number, number, number], flip = false, sway?: number): void {
    const base = this.pos.length / 3;
    pairs.forEach((pair, i) => {
      const t = i / (pairs.length - 1);
      pair.forEach((p, s) => {
        this.pos.push(...p);
        this.nor.push(...normal);
        const [u, v] = along === 'u' ? [t, s] : [s, flip ? 1 - t : t];
        this.uv.push(rect[0] + u * rect[2], rect[1] + v * rect[3]);
        this.sway.push(sway ?? (flip ? 0.05 : 0.015 + t * 0.1));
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

const SOLID: Rect = [SOLID_UV[0], SOLID_UV[1], 0.0001, 0.0001];
/** A bare bush: wiry stems that fork once, each a tapering strip. */
function thorn(): InstancedBufferGeometry {
  const b = new Cards();
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const far = 0.25 + ((i * 7) % 5) * 0.14;
    const tall = 0.95 - far * 0.45;
    const at = (t: number, w: number): readonly [readonly [number, number, number], readonly [number, number, number]] => {
      const [r, y] = [far * t ** 0.8 + Math.sin(t * 5 + i) * 0.04, tall * t];
      return [[c * r - s * w, y, s * r + c * w], [c * r + s * w, y, s * r - c * w]];
    };
    b.strip([at(0, 0.022), at(0.5, 0.016), at(1, 0.003)], SOLID, 'v', [c * 0.5, 0.8, s * 0.5]);
    for (const q of [-1, 1]) {
      const [x, y, z] = [c * far * 0.55, tall * 0.5, s * far * 0.55];
      const [e, f] = [Math.cos(a + q * 0.9) * 0.24, Math.sin(a + q * 0.9) * 0.24];
      b.strip([[[x, y - 0.012, z], [x, y + 0.012, z]], [[x + e, y + 0.22, z + f], [x + e, y + 0.226, z + f]]], SOLID, 'v', [c * 0.4, 0.9, s * 0.4]);
    }
  }
  return b.build();
}

/** Blades of hoarfrost that fan out of the snow. */
function rime(): InstancedBufferGeometry {
  const b = new Cards();
  for (let i = 0; i < 10; i++) {
    const a = i * 2.4;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const [far, tall, w] = [0.14 + (i % 4) * 0.13, 1 - (i % 4) * 0.19, 0.055];
    const at = (t: number, k: number): readonly [readonly [number, number, number], readonly [number, number, number]] => [[c * far * t - s * k, tall * t, s * far * t + c * k], [c * far * t + s * k, tall * t, s * far * t - c * k]];
    b.strip([at(0, w * 0.6), at(0.45, w), at(1, 0.002)], SOLID, 'v', [c * 0.6, 0.6, s * 0.6]);
  }
  return b.build();
}

/** Slim leaves around a stalk with a cup of light on top. */
function herb(): InstancedBufferGeometry {
  const b = new Cards();
  for (let i = 0; i < 6; i++) {
    const a = i * 1.047;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const at = (r: number, y: number, w: number): readonly [readonly [number, number, number], readonly [number, number, number]] => [[c * r - s * w, y, s * r + c * w], [c * r + s * w, y, s * r - c * w]];
    b.strip([at(0.02, 0, 0.03), at(0.2, 0.26, 0.06), at(0.44, 0.2, 0.004)], SOLID, 'v', [c * 0.3, 0.95, s * 0.3], true);
    b.strip([at(0.01, 0.72, 0.035), at(0.13, 0.9, 0.075), at(0.17, 1.12, 0.004)], SOLID, 'v', [c * 0.6, 0.7, s * 0.6], false, 0.09);
  }
  for (const q of [0, 1]) b.strip([[[-0.014 * q, 0, -0.014 * (1 - q)], [0.014 * q, 0, 0.014 * (1 - q)]], [[-0.01 * q, 0.76, -0.01 * (1 - q)], [0.01 * q, 0.76, 0.01 * (1 - q)]]], SOLID, 'v', [0, 0.9, 0.3], true);
  return b.build();
}

/** A few stones that lie together, half sunk. */
function grit(): InstancedBufferGeometry {
  const b = new Cards();
  for (const [x, z, r, h, n] of [[0, 0, 0.42, 0.34, 6], [0.62, 0.2, 0.24, 0.2, 5], [-0.3, 0.58, 0.19, 0.13, 4], [-0.62, -0.28, 0.14, 0.1, 4]] as const) {
    const rim = (k: number, up: number): [number, number, number] => {
      const a = ((k % n) / n) * 6.283 + x * 5;
      const q = r * (0.8 + hash2(k % n, Math.round(x * 50), 739) * 0.45) * (up ? 0.62 : 1);
      return [x + Math.cos(a) * q, up ? h * (0.72 + hash2(k % n, 3, 740) * 0.35) : -0.08, z + Math.sin(a) * q];
    };
    for (let k = 0; k < n; k++) {
      const a = ((k + 0.5) / n) * 6.283 + x * 5;
      b.strip([[rim(k, 0), rim(k + 1, 0)], [rim(k, 1), rim(k + 1, 1)]], SOLID, 'v', [Math.cos(a) * 0.85, 0.45, Math.sin(a) * 0.85], false, 0);
      b.strip([[rim(k, 1), rim(k + 1, 1)], [[x, h, z], [x, h, z]]], SOLID, 'v', [Math.cos(a) * 0.2, 0.97, Math.sin(a) * 0.2], false, 0);
    }
  }
  return b.build();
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
