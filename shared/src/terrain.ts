import { WATER_Y, WORLD_SEED } from './constants';
import { climateAt, coast, farHeight, rangeAt, seaBed, shoreAt } from './lands';
import { lerp, smoothstep } from './math';
import { fbm, noise, ridged } from './noise';
import { gorgeHeight, valleyHeight, valleyWeight } from './river-valley';
import { GARDEN_BRIDGES, SAKURA, sakuraHeight, sakuraWeight } from './sanctuary';

export type BiomeName = 'valley' | 'sakura' | 'river' | 'plains' | 'mountain' | 'bamboo' | 'lake' | 'snow' | 'tundra' | 'desert' | 'savanna' | 'demon' | 'jungle';

/** Blend weights in [0, 1]; whatever is left over is temperate country. */
export interface Biome {
  /** High ranges of the first lands, with snow on their tops. */
  peaks: number;
  bamboo: number;
  lake: number;
  /** Ice all year. */
  snow: number;
  tundra: number;
  desert: number;
  savanna: number;
  demon: number;
  jungle: number;
}
export const newBiome = (): Biome => ({ peaks: 0, bamboo: 0, lake: 0, snow: 0, tundra: 0, desert: 0, savanna: 0, demon: 0, jungle: 0 });

export const LAKE = { x: 0, z: 720, radius: 260 } as const;

const S = WORLD_SEED;
const scratch = newBiome();

/** Around the place of arrival: mountains at -Z, bamboo at +X, lake at +Z. Beyond that, the climates of the Earth. */
export function biomeAt(x: number, z: number, out: Biome): Biome {
  out.peaks = out.bamboo = out.lake = out.snow = out.tundra = out.desert = out.savanna = out.demon = out.jungle = 0;
  const r = Math.hypot(x, z);
  const t = smoothstep(470, 660, r);
  if (t === 0) return out;
  const c = climateAt(x, z);
  const [lx, lz] = [SAKURA.x - x, SAKURA.z - z];
  // The sanctuary and its river valley keep their own climate.
  const calm = r < 1900 ? (1 - sakuraWeight(x, z)) * (1 - valleyWeight(lx, lz)) : 1;
  let rest = calm;
  for (const k of ['snow', 'tundra', 'desert', 'savanna', 'demon', 'jungle'] as const) {
    out[k] = c[k] * calm;
    rest -= out[k];
  }
  if (r > 1950) return out;
  const wx = x + noise(x / 210, z / 210, S + 40) * 110;
  const wz = z + noise(x / 210, z / 210, S + 41) * 110;
  const inv = 1 / Math.hypot(wx, wz);
  const near = t * Math.max(0, rest);
  // The ranges start at cos(45°), so two neighbours never overlap.
  const way = (d: number) => near * smoothstep(0.71, 0.86, d * inv);
  // The high range starts farther out, behind the cliffs that close the view from the pond.
  out.peaks = smoothstep(600, 790, r) * smoothstep(1750, 1350, r) * Math.max(0, rest) * smoothstep(0.71, 0.86, -wz * inv);
  // Towards the river valley it runs out in foothills.
  const dv = Math.hypot(Math.max(0, Math.abs(lx) - 335), Math.max(0, Math.abs(lz - 378) - 165));
  if (dv < 420) out.peaks *= smoothstep(40, 300, dv + noise(x / 90, z / 90, S + 42) * 90);
  out.lake = way(wz) * smoothstep(1250, 1050, r);
  out.bamboo = way(wx) * smoothstep(1900, 1600, r);
  return out;
}

/** The region a point lies in. */
export function dominantBiome(x: number, z: number): BiomeName {
  if (Math.hypot(x - SAKURA.x, z - SAKURA.z) < SAKURA.radius) return 'sakura';
  if (valleyWeight(SAKURA.x - x, SAKURA.z - z) > 0.7) return 'river';
  const b = biomeAt(x, z, scratch);
  for (const k of ['bamboo', 'lake', 'snow', 'tundra', 'desert', 'savanna', 'demon', 'jungle'] as const) if (b[k] > 0.5) return k;
  if (b.peaks > 0.5 || rangeAt(x, z) > 45) return 'mountain';
  return Math.hypot(x, z) < 950 ? 'valley' : 'plains';
}

const riverX = (z: number): number => 175 + 34 * Math.sin(z * 0.009) + 13 * Math.sin(z * 0.023 + 1);

/** Approximate distance to the centre line of the river that feeds and drains the lake. */
export function riverDistance(x: number, z: number): number {
  // It leaves the lake again on the far side and runs on to the sea.
  const over = z < -190 ? -190 - z : z > 1500 ? z - 1500 : 0;
  return Math.hypot(x - riverX(z), over);
}

/**
 * The glen where players arrive, laid out the way water would shape it. Rain and mist soak into the
 * forested massifs and come out as a spring (SPRING). Its creek (CREEK) leaps down a rock step (BLUFF)
 * and scours a basin below it (POND). A sill of boulders holds the water back; what spills over
 * the sill (OUTLET) runs on to the river.
 */
export const POND = { x: 1.5, z: -26.5, rx: 10.5, rz: 16.5 } as const;
export const TEAHOUSE = { x: 27, z: -45, y: 1.4 } as const;
/** Keeps the edge of the bluff from being a plain ellipse. */
export const bluffWobble = (x: number, z: number): number => 1 + noise(x / 13, z / 13, S + 102) * 0.15;
/** East end of a spur that climbs westwards to the spring. */
export const BLUFF = { x: -27, z: -24, rx: 19, rz: 25, height: 7 } as const;
export const SPRING = { x: -80, z: -63 } as const;
/** Creek bed: x, z, height. It only ever descends. */
export const CREEK: readonly (readonly [number, number, number])[] = [
  [-80, -63, 11], [-66, -57, 9.8], [-54, -44, 8.6], [-43, -38, 7.6], [-33, -26, 6.6], [-23, -21, 5.6], [-17, -20.5, 5.2],
];
/** Where the creek goes over the edge: z and half width of each fall. */
export const FALL_LANES: readonly (readonly [number, number])[] = [[-20.5, 1.5], [-24, 0.85], [-17.2, 0.65], [-28.6, 0.5]];
export const OUTLET: readonly (readonly [number, number])[] = [
  [6, -22], [11, -22.8], [16, -23.3], [22, -21.6], [27, -15], [29, -4], [33, 9], [46, 21], [84, 27], [130, 24], [188, 22],
];
/** Red timber bridge that carries the footpath over the outlet: both ends, half width, height of the arch. */
export const FOOTBRIDGE = { a: [16.6, -19.6], b: [15.5, -26.5], hw: 0.7, rise: 0.55 } as const;
export interface Footbridge { a: readonly [number, number]; b: readonly [number, number]; hw: number; rise: number }
/** All small timber bridges, in world coordinates: the valley's, then those of the cherry gardens. */
export const FOOTBRIDGES: readonly Footbridge[] = [
  FOOTBRIDGE, ...GARDEN_BRIDGES.map(({ a, b, hw, rise }) => ({ a: [SAKURA.x - a[0], SAKURA.z - a[1]], b: [SAKURA.x - b[0], SAKURA.z - b[1]], hw, rise }) as const),
];
const deckEnds = new Map<Footbridge, readonly [number, number]>();
/** Deck height of a bridge; t runs 0..1 along it. */
export function footbridgeY(bridge: Footbridge, t: number): number {
  let ends = deckEnds.get(bridge);
  if (!ends) deckEnds.set(bridge, (ends = [heightAt(...bridge.a) + 0.06, heightAt(...bridge.b) + 0.06]));
  return lerp(ends[0], ends[1], t) + bridge.rise * (1 - (t * 2 - 1) ** 2);
}
/** Forested massifs with bare cliff faces: x, z, radius, height, sheerness. Together they frame the view across the pond. */
export const MESAS: readonly (readonly [number, number, number, number, number])[] = [
  [-62, -400, 122, 120, 1], [238, -420, 138, 156, 1], [76, -470, 110, 76, 0], [-262, -600, 170, 225, 0.6],
  [345, -290, 115, 142, 0], [-305, -275, 104, 118, 0], [-315, 75, 78, 104, 0], [345, 175, 80, 124, 0],
];

export interface Landmark {
  x: number;
  z: number;
  y: number;
}
export const GATE: Landmark = { x: 58, z: -102, y: 4.4 };
export const PAGODA: Landmark = { x: -95, z: -120, y: 9 };
/** Open tea pavilion on the far shore; `floor` is its deck height, `half` half the width of the deck. */
export const PAVILION = { x: 5, z: -49.5, y: -1.7, floor: -1.34, half: 2.5 } as const;
/** `back`: a chair one leaves forwards. `tea`: a table with a pot stands in front of it. */
export interface Seat { x: number; y: number; z: number; yaw: number; back: boolean; tea: boolean }
/** Stools around the tea table, each facing it. */
export const SEATS: readonly Seat[] = [0.25, 0.75, 1.25, 1.75].map((k) => ({
  x: PAVILION.x + Math.sin(k * Math.PI) * 0.98, y: PAVILION.floor, z: PAVILION.z + Math.cos(k * Math.PI) * 0.98, yaw: (k - 1) * Math.PI, back: false, tea: true,
}));
const PADS: readonly (readonly [Landmark, number, number])[] = [[TEAHOUSE, 8.5, 19], [GATE, 9, 30], [PAGODA, 13, 32], [PAVILION, 3.6, 7.5]];

/** Normalised distance from the pond centre; the shoreline is at 1. */
export const pondShore = (x: number, z: number): number =>
  Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz)
    * (1 + noise(x / 13, z / 13, S + 100) * 0.16 + noise(x / 5, z / 5, S + 101) * 0.05);

/** Footpath: around the shore, over the bridge, up the steps past the teahouse, then on to the sect gate. */
export const PATH: readonly (readonly [number, number])[] = [
  [-4, 16], [5, 4], [12.5, -4], [16.8, -11], [16.6, -19.6], [15.5, -26.5], [16.4, -35], [16.5, -45], [20, -60], [35, -76], [58, -89], [58, -118], [52, -160], [40, -205],
];

/** Side path to the tea pavilion. */
export const TEA_PATH: typeof PATH = [[16.4, -39], [12.8, -45], [8.3, -49.5]];

/** Rounds the corners of a polyline, keeping its ends. */
function rounded(line: typeof PATH): (readonly [number, number])[] {
  let out = [...line];
  for (let k = 0; k < 2; k++) {
    const next = [out[0]!];
    for (let i = 0; i < out.length - 1; i++) {
      const [a, b] = [out[i]!, out[i + 1]!];
      if (i > 0) next.push([lerp(a[0], b[0], 0.25), lerp(a[1], b[1], 0.25)]);
      if (i < out.length - 2) next.push([lerp(a[0], b[0], 0.75), lerp(a[1], b[1], 0.75)]);
    }
    next.push(out[out.length - 1]!);
    out = next;
  }
  return out;
}
/** The paved garden walks: to the bridge, up past the teahouse, to the pavilion, and to the teahouse steps. */
export const GARDEN_WALKS: readonly (readonly (readonly [number, number])[])[] = [
  rounded(PATH.slice(1, 5)), rounded(PATH.slice(5, 9)), rounded(TEA_PATH), [[16.5, -45], [19.4, -45]],
];
/** Half width of the paving, kerbs included. */
export const WALK_HALF = 0.95;
/** Stone lanterns beside the walks: x, z, size. */
export const LANTERNS: readonly (readonly [number, number, number])[] = [
  [6.4, 1, 0.82], [15, -12.6, 0.86], [18.1, -18.9, 0.92], [13.9, -27.4, 0.92], [15, -38.2, 0.8], [18.2, -46.9, 0.95], [9, -47.6, 0.82],
];

/** Distance to a polyline, and how far along it the closest point lies (in points). */
function along(line: readonly (readonly number[])[], x: number, z: number): [number, number] {
  let best = Infinity;
  let at = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i] as [number, number];
    const [bx, bz] = line[i + 1] as [number, number];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) [best, at] = [d, i + t];
  }
  return [best, at];
}

/** Distance to the centre of the footpath. */
export const pathDistance = (x: number, z: number): number => Math.min(along(PATH, x, z)[0], along(TEA_PATH, x, z)[0]);
/** Distance to the centre of the stream that drains the pond. */
export const outletDistance = (x: number, z: number): number => (x < -10 || z < -40 || z > 60 ? Infinity : along(OUTLET, x, z)[0]);
/** Distance to the centre of the creek above the falls. */
export const creekDistance = (x: number, z: number): number => along(CREEK, x, z)[0];

/** Wooded foot slopes, a cliff band that is sheer in places and broken in others, then a domed top. */
function mesaHeight(x: number, z: number): number {
  let h = 0;
  for (const [mx, mz, radius, height, wall] of MESAS) {
    const d = Math.hypot(x - mx, z - mz) / radius;
    if (d > 2.1) continue;
    const q = d * (1 + noise(x / 88, z / 88, S + 110) * (0.3 - wall * 0.12) + noise(x / 27, z / 27, S + 111) * 0.12);
    const sheer = Math.max(wall, smoothstep(-0.35, 0.25, noise(x / 74, z / 74, S + 112)));
    const face = smoothstep(1.02 + (1 - sheer) * 0.3, 0.86 - (1 - sheer) * 0.12, q);
    const band = 0.42 + wall * 0.16;
    h = Math.max(h, height * (0.3 * smoothstep(1.7, 0.95, q) + band * face + (0.7 - band) * smoothstep(0.92, 0.05, q)) * (1 + noise(x / 41, z / 41, S + 113) * 0.1));
  }
  return h;
}

/** Shapes the glen into otherwise gentle ground. */
function glenHeight(x: number, z: number, h: number): number {
  // Water gathers at the lowest point, so the ground dips towards it from every side.
  const e = pondShore(x, z);
  if (e < 3.4) h = lerp(WATER_Y + 1.15 + noise(x / 6, z / 6, S + 103) * 0.3, h, smoothstep(1.2, 3.4, e));
  const east = Math.max(0, x - BLUFF.x);
  const west = Math.max(0, BLUFF.x - x);
  const b = Math.hypot(east / BLUFF.rx, (z - BLUFF.z + west * 0.55) / (BLUFF.rz + west * 0.25)) * bluffWobble(x, z);
  // Ground behind the sheer rock of crag.ts: a low step, a shelf and the top.
  if (b < 1) h += (BLUFF.height + west * 0.09) * (0.28 * smoothstep(0.96, 0.88, b) + 0.66 * smoothstep(0.8, 0.68, b) + 0.06 * smoothstep(0.6, 0.2, b));
  // Headwall of the spring: rock the water seeps out of.
  const head = Math.hypot(x - SPRING.x + 8, z - SPRING.z + 5);
  if (head < 13) h += 4.5 * smoothstep(13, 6, head);
  for (const [p, inner, outer] of PADS) {
    const t = Math.hypot(x - p.x, z - p.z);
    if (t < outer) h = lerp(p.y, h, smoothstep(inner, outer, t));
  }
  if (x < -10 && x > -90) {
    const [d, i] = along(CREEK, x, z);
    if (d < 6) {
      const k = Math.min(CREEK.length - 2, Math.floor(i));
      const bed = lerp(CREEK[k]![2], CREEK[k + 1]![2], i - k);
      h = lerp(bed, h, smoothstep(0.9, 6, d));
    }
  }
  // Deepest below the falls, shelving towards the outlet.
  if (e < 1.34) {
    const pool = 2.4 * smoothstep(9, 2, Math.hypot(x + 5, z + 21));
    h = e < 1 ? lerp(WATER_Y + 0.05, WATER_Y - 2.1 - pool, smoothstep(1, 0.35, e)) : lerp(WATER_Y + 0.05, h, smoothstep(1, 1.34, e));
  }
  return h;
}

/** Cuts the outlet stream: a riffle over the sill at the pond's edge, pools further down. */
function outletHeight(x: number, z: number, h: number): number {
  const [d, i] = along(OUTLET, x, z);
  // Narrow where the bridge stands, wider on the flats below.
  const half = lerp(1.1, 3.2, smoothstep(1.5, 5, i));
  const bank = half + lerp(1.6, 16, smoothstep(2.2, 4, i));
  if (d > bank + 0.8) return h;
  const bed = lerp(WATER_Y - 0.16, WATER_Y - 1.1, smoothstep(1, 4, Math.hypot(x - 11.5, z + 22.9)));
  return Math.min(h, lerp(bed, h, smoothstep(half * 0.3, bank + 0.8, d)));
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
  if (vale < 1 && lz > 180 && lz < 860 && lx > -520 && lx < 470) wild = lerp(gorgeHeight(lx, lz, wild), wild, smoothstep(0.9, 1, vale));
  return own > 0 ? lerp(wild, sakuraHeight(lx, lz), own) : wild;
}

/** People built the walks: the ground is cut and filled until they lie level from side to side. */
function walkHeight(x: number, z: number, h: number): number {
  let best = 4;
  let [cx, cz] = [x, z];
  for (const line of GARDEN_WALKS) {
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, az] = line[i]!;
      const [dx, dz] = [line[i + 1]![0] - ax, line[i + 1]![1] - az];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < best) [best, cx, cz] = [d, ax + dx * t, az + dz * t];
    }
  }
  return best < 4 ? lerp(wildHeight(cx, cz, false), h, smoothstep(1.9, 4, best)) : h;
}

function wildHeight(x: number, z: number, level = true): number {
  const r = Math.hypot(x, z);
  const { inland } = shoreAt(x, z);
  if (inland < -80) return seaBed(x, z);
  const { peaks, bamboo, lake } = biomeAt(x, z, scratch);

  let h = 6 + fbm(x / 230, z / 230, 4, S) * 22 + fbm(x / 46, z / 46, 2, S + 7) * 2.2;
  const g = Math.hypot(x, z + 40);
  h = lerp(0.35 + noise(x / 30, z / 30, S + 9) * 0.8 + noise(x / 9, z / 9, S + 8) * 0.25, h, smoothstep(60, 200, g));
  if (g < 190) h = lerp(glenHeight(x, z, h), h, smoothstep(150, 190, g));
  if (r < 1080) h += mesaHeight(x, z);
  if (bamboo > 0) h += bamboo * 7;
  if (peaks > 0) h += peaks * (18 + ridged(x / 460, z / 460, 5, S + 30) ** 1.4 * 330);
  if (lake > 0 || (z > 300 && r < 1100)) {
    const d = Math.hypot(x - LAKE.x, z - LAKE.z) + noise(x / 70, z / 70, S + 50) * 34;
    h = lerp(-17, h, smoothstep(LAKE.radius * 0.62, LAKE.radius * 1.3, d));
  }

  if (x > -2 && x < 215 && z > -31 && z < 50) h = outletHeight(x, z, h);
  if (level && x > 1 && x < 25 && z > -65 && z < 9) h = walkHeight(x, z, h);

  const river = riverDistance(x, z);
  if (river < 95) {
    let cut = lerp(lerp(h, WATER_Y + 2.4, 0.88), h, smoothstep(20, 95, river));
    cut = lerp(-7, cut, smoothstep(5, 19, river));
    // In the lake it may only dig, never fill.
    h = lerp(cut, Math.min(h, cut), smoothstep(440, 520, z));
  }

  if (r < 1000) return h;
  // Out here the climates of the Earth take over, and its seas.
  const c = climateAt(x, z);
  return coast(x, z, lerp(h, farHeight(x, z, h, c, inland), smoothstep(1000, 1200, r)), inland, c.snow);
}

/** Rise over run, from central differences. */
export function slopeAt(x: number, z: number, e = 1.5): number {
  return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
}
