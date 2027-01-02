import { WATER_Y, WORLD_SEED } from './constants';
import { GROVE, KINDS, LAKE, carve, climateAt, coast, farHeight, liftAt, rangeAt, reefAt, seaBed, shoreAt, wilds, type Climate } from './lands';
import { lerp, smoothstep } from './math';
import { fbm, noise } from './noise';
import { realmHeight } from './realms';
import { gorgeHeight, valleyHeight, valleyWeight } from './river-valley';
import { GARDEN_BRIDGES, SAKURA, sakuraHeight, sakuraWeight } from './sanctuary';

export type BiomeName = 'valley' | 'sakura' | 'river' | 'plains' | 'mountain' | 'bamboo' | 'lake' | 'taiga' | 'desert' | 'savanna' | 'jungle' | 'demon' | 'ice' | 'reef';

/** Blend weights in [0, 1]; whatever is left over is temperate country. */
export interface Biome extends Climate { bamboo: number }
export const newBiome = (): Biome => ({ bamboo: 0, desert: 0, steppe: 0, savanna: 0, jungle: 0, taiga: 0, alpine: 0, demon: 0, ice: 0 });

const S = WORLD_SEED;
const scratch = newBiome();

/** The climates of the Earth, and the bamboo south of the Yangtze. */
export function biomeAt(x: number, z: number, out: Biome): Biome {
  const c = climateAt(x, z);
  const [lx, lz] = [SAKURA.x - x, SAKURA.z - z];
  // The sanctuary and its river valley keep their own climate.
  const calm = Math.abs(lx) < 800 && Math.abs(lz) < 1000 ? (1 - sakuraWeight(x, z)) * (1 - smoothstep(0.25, 1, valleyWeight(lx, lz) + noise(x / 75, z / 75, S + 41) * 0.45 * (1 - valleyWeight(lx * 1.18, lz)))) : 1;
  let rest = calm;
  for (const k of KINDS) rest -= out[k] = c[k] * calm;
  const d = Math.hypot(x - GROVE.x, z - GROVE.z);
  out.bamboo = d < 330 ? Math.max(0, rest) * smoothstep(235, 165, d + noise(x / 70, z / 70, S + 40) * 34) : 0;
  return out;
}

/** The region a point lies in. */
export function dominantBiome(x: number, z: number): BiomeName {
  if (Math.hypot(x - SAKURA.x, z - SAKURA.z) < SAKURA.radius) return 'sakura';
  if (valleyWeight(SAKURA.x - x, SAKURA.z - z) > 0.7) return 'river';
  if (Math.hypot(x - LAKE.x, (z - LAKE.z) * 0.6) < 195) return 'lake';
  if (reefAt(x, z) > 0.3) return 'reef';
  const b = biomeAt(x, z, scratch);
  for (const k of ['demon', 'ice', 'bamboo', 'desert', 'savanna', 'jungle'] as const) if (b[k] > 0.5) return k;
  if (b.alpine > 0.5 || rangeAt(x, z) > 45) return 'mountain';
  if (b.taiga > 0.5) return 'taiga';
  return wilds(x, z) < 0.5 ? 'valley' : 'plains';
}

const riverX = (z: number): number => 175 + 34 * Math.sin(z * 0.009) + 13 * Math.sin(z * 0.023 + 1);

/** Where it flows into the Yangtze. */
const MOUTH = 208;
/** Approximate distance to the centre line of the river that takes up the water of the glen. */
export function riverDistance(x: number, z: number): number {
  const over = z < -190 ? -190 - z : z > MOUTH ? z - MOUTH : 0;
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
  [-62, -400, 122, 120, 1], [238, -420, 138, 156, 1], [76, -470, 110, 76, 0],
  [335, -290, 108, 142, 0], [-305, -275, 104, 118, 0], [-315, 75, 78, 104, 0], [300, 325, 80, 124, 0],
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

/** 1 where the land stands as high as on the Earth; 0 in the first lands, which have a shape of their own. */
export function wildness(x: number, z: number): number {
  let w = wilds(x, z);
  if (w === 0) return 0;
  const [lx, lz] = [SAKURA.x - x, SAKURA.z - z];
  if (Math.abs(lx) < 800 && Math.abs(lz) < 1000) {
    const vale = Math.hypot(Math.max(0, Math.abs(lx) - 335), Math.max(0, Math.abs(lz - 378) - 165));
    w *= smoothstep(60, 420, vale) * smoothstep(SAKURA.radius, SAKURA.radius + 300, Math.hypot(lx, lz));
  }
  return w;
}

function wildHeight(x: number, z: number, level = true): number {
  const { inland } = shoreAt(x, z);
  if (inland < -80) return seaBed(x, z, inland);
  const { bamboo } = biomeAt(x, z, scratch);

  let h = 6 + fbm(x / 230, z / 230, 4, S) * 22 + fbm(x / 46, z / 46, 2, S + 7) * 2.2;
  const g = Math.hypot(x, z + 40);
  h = lerp(0.35 + noise(x / 30, z / 30, S + 9) * 0.8 + noise(x / 9, z / 9, S + 8) * 0.25, h, smoothstep(60, 200, g));
  if (g < 190) h = lerp(glenHeight(x, z, h), h, smoothstep(150, 190, g));
  if (bamboo > 0) h += bamboo * 5;
  const home = Math.abs(x) < 900 && Math.abs(z) < 900;
  // The real height of the land, where the first lands leave room for it.
  const wild = wildness(x, z);
  const lift = wild > 0 ? liftAt(x, z) * wild * smoothstep(-5, 60, inland) : 0;
  const mesa = home ? mesaHeight(x, z) : 0;
  h += Math.max(mesa, lift);

  if (x > -2 && x < 215 && z > -31 && z < 50) h = outletHeight(x, z, h);
  if (level && x > 1 && x < 25 && z > -65 && z < 9) h = walkHeight(x, z, h);

  const river = home ? riverDistance(x, z) : 99;
  if (river < 95) {
    const cut = lerp(lerp(h, WATER_Y + 2.4, 0.88), h, smoothstep(20, 95, river));
    h = Math.min(h, lerp(-7, cut, smoothstep(5, 19, river)));
  }
  if (g < 150) return h;

  // Out here the climates of the Earth take over, with its rivers, lakes and seas.
  const climes = wilds(x, z);
  if (climes > 0) {
    const far = farHeight(x, z, h, climateAt(x, z), inland, lift);
    // The cliffs stand on their own ground.
    h = lerp(h, Math.max(far, mesa), climes);
  }
  return realmHeight(x, z, coast(x, z, lerp(h, carve(x, z, h), smoothstep(150, 200, g)), inland, climes > 0 ? climateAt(x, z).ice : 0));
}

/** Rise over run, from central differences. */
export function slopeAt(x: number, z: number, e = 1.5): number {
  return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
}
