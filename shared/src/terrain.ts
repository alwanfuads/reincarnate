import { WATER_Y, WORLD_RADIUS, WORLD_SEED } from './constants';
import { lerp, smoothstep } from './math';
import { fbm, noise, ridged } from './noise';
import { valleyHeight, valleyWeight } from './river-valley';
import { SAKURA, sakuraHeight, sakuraWeight } from './sanctuary';

export type BiomeName = 'valley' | 'sakura' | 'river' | 'snow' | 'bamboo' | 'lake' | 'desert';

/** Blend weights in [0, 1]; whatever is left over is the central valley. */
export interface Biome {
  snow: number;
  bamboo: number;
  lake: number;
  desert: number;
}

export const LAKE = { x: 0, z: 720, radius: 260 } as const;

const S = WORLD_SEED;
const scratch: Biome = { snow: 0, bamboo: 0, lake: 0, desert: 0 };

/** Snow at -Z, bamboo at +X, lake at +Z, desert at -X. */
export function biomeAt(x: number, z: number, out: Biome): Biome {
  const r = Math.hypot(x, z);
  const t = smoothstep(470, 660, r);
  if (t === 0) {
    out.snow = out.bamboo = out.lake = out.desert = 0;
    return out;
  }
  const wx = x + noise(x / 210, z / 210, S + 40) * 110;
  const wz = z + noise(x / 210, z / 210, S + 41) * 110;
  const inv = 1 / Math.hypot(wx, wz);
  // The ranges start at cos(45°), so two neighbours never overlap.
  const w = (d: number) => t * smoothstep(0.71, 0.86, d * inv);
  out.snow = w(-wz);
  out.lake = w(wz);
  out.bamboo = w(wx);
  out.desert = w(-wx);
  // The sanctuary and its river valley keep their own climate.
  const calm = (1 - sakuraWeight(x, z)) * (1 - valleyWeight(SAKURA.x - x, SAKURA.z - z));
  if (calm < 1) for (const k of ['snow', 'bamboo', 'lake', 'desert'] as const) out[k] *= calm;
  return out;
}

export function dominantBiome(x: number, z: number): BiomeName {
  if (Math.hypot(x - SAKURA.x, z - SAKURA.z) < SAKURA.radius) return 'sakura';
  if (valleyWeight(SAKURA.x - x, SAKURA.z - z) > 0.7) return 'river';
  const b = biomeAt(x, z, scratch);
  if (b.snow > 0.5) return 'snow';
  if (b.bamboo > 0.5) return 'bamboo';
  if (b.lake > 0.5) return 'lake';
  if (b.desert > 0.5) return 'desert';
  return 'valley';
}

const riverX = (z: number): number => 175 + 34 * Math.sin(z * 0.009) + 13 * Math.sin(z * 0.023 + 1);

/** Approximate distance to the centre line of the river that feeds the lake. */
export function riverDistance(x: number, z: number): number {
  const over = z < -330 ? -330 - z : z > 620 ? z - 620 : 0;
  return Math.hypot(x - riverX(z), over);
}

/** The glen where players arrive: a pond below a waterfall, a teahouse and forested cliffs. */
export const POND = { x: -4, z: -40, rx: 33, rz: 29 } as const;
export const TEAHOUSE = { x: 45, z: -60, y: 3.4 } as const;
export const BLUFF = { x: -66, z: -44, rx: 38, rz: 46, height: 15 } as const;
/** Forested massifs with bare cliff faces: x, z, radius, height. Together they frame the view across the pond. */
export const MESAS: readonly (readonly [number, number, number, number])[] = [
  [-95, -395, 132, 122], [95, -470, 105, 88], [345, -290, 115, 142], [-305, -275, 104, 118], [-250, -470, 140, 172], [-315, 75, 78, 104], [345, 175, 80, 124],
];

export interface Landmark {
  x: number;
  z: number;
  y: number;
}
export const GATE: Landmark = { x: 30, z: -112, y: 2.6 };
export const PAGODA: Landmark = { x: -52, z: -142, y: 7 };
/** Level building ground: landmark, inner and outer radius. */
const PADS: readonly (readonly [Landmark, number, number])[] = [[TEAHOUSE, 11, 30], [GATE, 9, 32], [PAGODA, 14, 38]];

/** Normalised distance from the pond centre; the shoreline is at 1. */
export const pondShore = (x: number, z: number): number =>
  Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz)
    * (1 + noise(x / 13, z / 13, S + 100) * 0.16 + noise(x / 5, z / 5, S + 101) * 0.05);

/** Footpath: from the shore, up the steps to the teahouse, then on to the sect gate. */
export const PATH: readonly (readonly [number, number])[] = [
  [2, 16], [9, 1], [24, -10], [33, -24], [37, -38], [42, -50], [36, -72], [31, -94], [30, -124], [22, -160], [26, -205],
];

/** Distance to the centre of the footpath. */
export function pathDistance(x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < PATH.length - 1; i++) {
    const [ax, az] = PATH[i]!;
    const [bx, bz] = PATH[i + 1]!;
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** Wooded foot slopes, a cliff band that is sheer in places and broken in others, then a domed top. */
function mesaHeight(x: number, z: number): number {
  let h = 0;
  for (const [mx, mz, radius, height] of MESAS) {
    const d = Math.hypot(x - mx, z - mz) / radius;
    if (d > 2.1) continue;
    const q = d * (1 + noise(x / 88, z / 88, S + 110) * 0.3 + noise(x / 27, z / 27, S + 111) * 0.12);
    const sheer = smoothstep(-0.35, 0.25, noise(x / 74, z / 74, S + 112));
    const face = smoothstep(1.02 + (1 - sheer) * 0.3, 0.86 - (1 - sheer) * 0.12, q);
    h = Math.max(h, height * (0.3 * smoothstep(1.7, 0.95, q) + 0.42 * face + 0.28 * smoothstep(0.92, 0.05, q)) * (1 + noise(x / 41, z / 41, S + 113) * 0.1));
  }
  return h;
}

/** Shapes the glen into otherwise gentle ground. */
function glenHeight(x: number, z: number, h: number): number {
  const e = pondShore(x, z);
  if (e < 1.5) h = e < 1 ? -6 + 3.05 * smoothstep(0.3, 1, e) : lerp(-2.95, h, smoothstep(1, 1.5, e));
  const b = Math.hypot((x - BLUFF.x) / BLUFF.rx, (z - BLUFF.z) / BLUFF.rz) * (1 + noise(x / 13, z / 13, S + 102) * 0.15);
  // Three rock steps with mossy ledges between them, for the falls to leap over.
  if (b < 1) h += BLUFF.height * (0.3 * smoothstep(1, 0.94, b) + 0.34 * smoothstep(0.86, 0.79, b) + 0.3 * smoothstep(0.71, 0.63, b) + 0.06 * smoothstep(0.6, 0.2, b));
  for (const [p, inner, outer] of PADS) {
    const t = Math.hypot(x - p.x, z - p.z);
    if (t < outer) h = lerp(p.y, h, smoothstep(inner, outer, t));
  }
  return h;
}

/** Terrain height. Pure function of position: no chunk or load order involved. */
export function heightAt(x: number, z: number): number {
  const own = sakuraWeight(x, z);
  if (own === 1) return sakuraHeight(SAKURA.x - x, SAKURA.z - z);
  const lx = SAKURA.x - x;
  const lz = SAKURA.z - z;
  const vale = valleyWeight(lx, lz);
  let wild = vale === 1 ? 0 : wildHeight(x, z);
  if (vale > 0) wild = lerp(wild, valleyHeight(lx, lz), vale);
  return own > 0 ? lerp(wild, sakuraHeight(lx, lz), own) : wild;
}

function wildHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const b = biomeAt(x, z, scratch);
  const { snow, bamboo, lake, desert } = b;

  let h = 6 + fbm(x / 230, z / 230, 4, S) * 22 + fbm(x / 46, z / 46, 2, S + 7) * 2.2;
  const g = Math.hypot(x, z + 40);
  h = lerp(0.35 + noise(x / 30, z / 30, S + 9) * 0.8 + noise(x / 9, z / 9, S + 8) * 0.25, h, smoothstep(60, 200, g));
  if (g < 150) h = glenHeight(x, z, h);
  if (r < 760) h += mesaHeight(x, z);
  if (bamboo > 0) h += bamboo * 7;
  if (desert > 0) {
    const crest = 1 - Math.abs(noise(x / 85 + noise(x / 60, z / 60, S + 20) * 0.5, z / 190, S + 21));
    h = lerp(h, 7 + fbm(x / 320, z / 320, 2, S + 22) * 14 + crest * crest * 11, desert);
  }
  if (snow > 0) h += snow * (18 + ridged(x / 460, z / 460, 5, S + 30) ** 1.4 * 330);
  if (lake > 0 || (z > 300 && r < 1100)) {
    const d = Math.hypot(x - LAKE.x, z - LAKE.z) + noise(x / 70, z / 70, S + 50) * 34;
    h = lerp(-17, h, smoothstep(LAKE.radius * 0.62, LAKE.radius * 1.3, d));
  }

  const river = riverDistance(x, z);
  if (river < 95) {
    h = lerp(lerp(h, WATER_Y + 2.4, 0.88), h, smoothstep(20, 95, river));
    h = lerp(-7, h, smoothstep(5, 19, river));
  }

  // Border range that closes off the world.
  const rim = smoothstep(WORLD_RADIUS - 190, WORLD_RADIUS + 130, r);
  if (rim > 0) h += rim * (70 + ridged(x / 300, z / 300, 4, S + 60) * 190);
  return h;
}

/** Rise over run, from central differences. */
export function slopeAt(x: number, z: number, e = 1.5): number {
  return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
}
