import { WATER_Y, WORLD_SEED } from './constants';
import { createRng, lerp, smoothstep } from './math';
import { noise } from './noise';
import { ARCHES, fenceRuns, valleyBoxes, valleyHeight } from './river-valley';

/**
 * Imperial Sakura Sanctuary: a castle above terraced gardens and koi ponds.
 * Everything here uses local metres: +z points at the entrance, -z at the castle. The place is
 * turned half round in the world, so the morning sun falls on the castle front.
 */
export const SAKURA = { x: 1230, z: -885, radius: 215, fade: 320 } as const;

const S = WORLD_SEED + 500;

export const toLocal = (x: number, z: number): [number, number] => [SAKURA.x - x, SAKURA.z - z];
/** The same half turn works both ways. */
export const toWorld = toLocal;

/** 1 inside the sanctuary, fading to 0 in the surrounding wilds. */
export const sakuraWeight = (x: number, z: number): number => {
  const d = Math.hypot(x - SAKURA.x, z - SAKURA.z);
  if (d >= SAKURA.fade) return 0;
  // Ends sooner on the entrance side, where the river valley begins.
  return smoothstep(lerp(SAKURA.fade, 240, smoothstep(110, 200, SAKURA.z - z)), SAKURA.radius - 8, d);
};

export const LEVEL = { garden: -1, court: 5, castle: 12 } as const;
/** Level terraces held by stone walls: half width, front edge, back edge, height. */
export const TERRACES = [
  { hx: 90, front: -18, back: -140, y: LEVEL.court },
  { hx: 70, front: -42, back: -134, y: LEVEL.castle },
] as const;
/** Flights of steps climbing towards -z. */
export const STAIRS = [
  { x: 0, hw: 6.5, z0: -5, y0: LEVEL.garden, z1: -18.5, y1: LEVEL.court },
  { x: 0, hw: 6, z0: -27, y0: LEVEL.court, z1: -42.5, y1: LEVEL.castle },
  { x: 0, hw: 4, z0: -63, y0: LEVEL.castle, z1: -70.5, y1: LEVEL.castle + 3.5 },
] as const;
export const BRIDGE = { x0: 6, x1: 34, z: 13, hw: 2.1, y: -0.75, rise: 2.9 } as const;
export const bridgeY = (x: number): number => {
  const t = ((x - BRIDGE.x0) / (BRIDGE.x1 - BRIDGE.x0)) * 2 - 1;
  return BRIDGE.y + BRIDGE.rise * (1 - t * t);
};
/** Deck height of a valley bridge; t runs 0..1 along it. */
export const archY = (b: { y: number; rise: number }, t: number): number => b.y + b.rise * (1 - (t * 2 - 1) ** 2);
export const PLAZA = { hx: 30, z0: 72, z1: 106, y: -0.85 } as const;
/** Monumental guardians beside the entrance: x, z, turn (radians from facing the entrance). */
export const FOXES = [
  { x: -33, z: 56, y: 1.2, size: 1, turn: 0.95 }, { x: 33, z: 56, y: 1.2, size: 1, turn: -0.95 },
  { x: -13, z: -9, y: LEVEL.garden, size: 0.42, turn: 0.5 }, { x: 13, z: -9, y: LEVEL.garden, size: 0.42, turn: -0.5 },
  { x: -11, z: -34, y: LEVEL.court, size: 0.36, turn: 0.5 }, { x: 11, z: -34, y: LEVEL.court, size: 0.36, turn: -0.5 },
  { x: -96, z: -18, y: 1.4, size: 0.24, turn: 0.4 }, { x: -108, z: -18, y: 1.4, size: 0.24, turn: -0.4 },
] as const;

/** Buildings by model name: centre, floor height, half extents of the clear ground around them. */
export const HALLS = {
  keep: { x: 0, z: -98, y: LEVEL.castle, hx: 31, hz: 28 },
  gate: { x: 0, z: -50, y: LEVEL.castle, hx: 16, hz: 7 },
  wing: { x: -51, z: -84, y: LEVEL.castle, hx: 15, hz: 11 },
  wing2: { x: 51, z: -84, y: LEVEL.castle, hx: 15, hz: 11 },
  turret: { x: -80, z: -30, y: LEVEL.court, hx: 7, hz: 7 },
  turret2: { x: 80, z: -30, y: LEVEL.court, hx: 7, hz: 7 },
  gallery: { x: -40, z: -27, y: LEVEL.court, hx: 20, hz: 5 },
  gallery2: { x: 40, z: -27, y: LEVEL.court, hx: 20, hz: 5 },
  pavilion: { x: 52, z: 2, y: -0.9, hx: 11, hz: 8 },
  teahouse: { x: 104, z: 2, y: 1, hx: 9, hz: 7 },
  shrine: { x: -102, z: -30, y: 1.4, hx: 6, hz: 6 },
  torii: { x: 0, z: 116, y: PLAZA.y, hx: 8, hz: 3 },
} as const;
export type Hall = keyof typeof HALLS;

/** Stone paths, as polylines with a half width. */
export const WALKS: readonly { hw: number; at: readonly (readonly [number, number])[] }[] = [
  { hw: 3, at: [[0, 104], [0, 140], [6, 170], [2, 205]] },
  { hw: 2.3, at: [[-27, 82], [-40, 77], [-49, 66], [-52, 46], [-46, 26], [-32, 9], [-15, 1], [0, 0]] },
  { hw: 2.3, at: [[27, 82], [40, 77], [49, 66], [52, 46], [48, 28], [42, 17], [34, 13]] },
  { hw: 2.3, at: [[6, 13], [1, 8], [0, 0], [0, -5]] },
  { hw: 1.8, at: [[42, 17], [50, 12], [52, 9]] },
  { hw: 1.5, at: [[-52, 46], [-72, 42], [-90, 24], [-101, 2], [-102, -23]] },
  { hw: 1.5, at: [[52, 46], [72, 46], [92, 36], [102, 22], [104, 9]] },
];

function segment(x: number, z: number, a: readonly [number, number], b: readonly [number, number]): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}

/** Distance to the nearest paving; zero or less on it. Local coordinates. */
export function walkDistance(x: number, z: number): number {
  let best = Math.max(Math.abs(x) - PLAZA.hx, PLAZA.z0 - z, z - PLAZA.z1);
  for (const w of WALKS) {
    for (let i = 0; i < w.at.length - 1; i++) best = Math.min(best, segment(x, z, w.at[i]!, w.at[i + 1]!) - w.hw);
  }
  return best;
}

/** Connected ponds: x, z, rx, rz. */
export const PONDS = [[0, 44, 37, 23], [20, 17, 9.5, 15], [22, 0, 15, 8.5], [80, 14, 13, 11]] as const;

/**
 * Where the water comes from and goes, in local coordinates. Three falls drop from the cliffs. The
 * western one feeds a creek that skirts the bamboo and leaps a rock step (STEP) into a plunge pool;
 * the other two join above the eastern pond. Everything drains through OUTFLOW to the brook that
 * rises at the edge of the river valley.
 * Creek beds: x, z, height; they only ever descend.
 */
export const GARDEN_CREEKS: readonly (readonly (readonly [number, number, number])[])[] = [
  [[-92, -122, 7.2], [-100, -100, 6.9], [-107, -78, 6.5], [-113, -55, 6.1], [-116, -32, 5.7], [-113, -10, 5.2], [-104, 5, 4.7], [-95, 13.2, 4.3], [-84, 21, 3.9], [-75, 26.3, 3.6], [-69, 27.4, 3.4]],
  [[54, -166, 10], [64, -149, 6.4], [80, -145, 5.9], [95, -133, 5.4], [99, -112, 3.9], [100, -85, 2.8], [104, -60, 2.1], [106, -42, 1.7], [99, -28, 1.3], [93, -14, 0.5], [88, -3, -1], [85, 5, -3.1]],
  [[128, -62, 4.6], [118, -54, 3], [106, -42, 1.7]],
].map((c) => meander(c as [number, number, number][]));

/** Rounds the corners off a course: three steps along a Catmull-Rom curve for each of its legs. */
function meander(c: readonly [number, number, number][]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < c.length - 1; i++) {
    const [p, a, b, q] = [c[Math.max(0, i - 1)]!, c[i]!, c[i + 1]!, c[Math.min(c.length - 1, i + 2)]!];
    for (let k = 0; k < 3; k++) {
      const t = k / 3;
      const at = (n: 0 | 1) => a[n] + 0.5 * t * (b[n] - p[n] + t * (2 * p[n] - 5 * a[n] + 4 * b[n] - q[n] + t * (3 * (a[n] - b[n]) + q[n] - p[n])));
      out.push([at(0), at(1), lerp(a[2], b[2], t)]);
    }
  }
  out.push(c[c.length - 1]!);
  return out;
}
export const STEP = { x: -72, z: 28, rx: 14, rz: 11, top: 3.6 } as const;
/** Where the western creek goes over the step: z and half width of each fall. */
export const STEP_LANES: readonly (readonly [number, number])[] = [[28.6, 1.25], [25.4, 0.7], [31.4, 0.5]];
/** Keeps the edge of the step from being a plain ellipse; world coordinates, as the rock is. */
export const stepWobble = (wx: number, wz: number): number => 1 + noise(wx / 9, wz / 9, S + 9) * 0.13;
const PLUNGE = { x: -54.3, z: 28.5, r: 3.5 } as const;
/** Level channels: pool to main pond, main pond to eastern pond, and the way out. */
const CHANNELS: readonly (readonly (readonly [number, number])[])[] = [
  [[-54.3, 28.5], [-48, 31.4], [-42, 33.5], [-34, 38]],
  [[32, 42], [46, 34], [56, 27], [70, 18]],
  [[83, 20], [83, 41], [76, 58], [66, 70], [54, 88], [40, 110], [30, 127], [27, 150], [27, 180], [26, 216], [26, 232]],
];
const CHANNEL_HALF = 1.9;
/** Small red bridges where a path meets running water: middle, direction of the path, length. */
const crossing = (x: number, z: number, dx: number, dz: number, len: number) => {
  const k = len / 2 / Math.hypot(dx, dz);
  return { x, z, a: [x - dx * k, z - dz * k], b: [x + dx * k, z + dz * k], hw: 1.05, rise: len * 0.06 } as const;
};
export const GARDEN_BRIDGES = [crossing(-47.65, 31.5, 6, -20, 8.6), crossing(48.9, 32, -4, -18, 8.6), crossing(83.3, 40.35, 20, -10, 9.8), crossing(-95.8, 12.5, -11, -22, 5)];

function course(line: readonly (readonly number[])[], x: number, z: number): [distance: number, at: number] {
  let best = Infinity;
  let at = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i] as [number, number];
    const [dx, dz] = [line[i + 1]![0]! - ax, line[i + 1]![1]! - az];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; at = i + t; }
  }
  return [best, at];
}
const boxed = <T extends readonly (readonly number[])[]>(line: T, pad: number) => ({
  line,
  x0: Math.min(...line.map((p) => p[0]!)) - pad, x1: Math.max(...line.map((p) => p[0]!)) + pad, z0: Math.min(...line.map((p) => p[1]!)) - pad, z1: Math.max(...line.map((p) => p[1]!)) + pad,
});
const channels = CHANNELS.map((c) => boxed(c, 18));
const creeks = GARDEN_CREEKS.map((c) => boxed(c, 16));

/** Distance to the middle of the nearest garden creek (at most 16), and the height of its bed there. */
export function gardenCreek(x: number, z: number): [distance: number, bed: number] {
  let best = 16;
  let bed = 0;
  for (const c of creeks) {
    if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue;
    const [d, i] = course(c.line, x, z);
    if (d >= best) continue;
    const k = Math.min(c.line.length - 2, Math.floor(i));
    best = d;
    bed = lerp(c.line[k]![2], c.line[k + 1]![2], i - k);
  }
  return [best, bed];
}

/** Roughly the distance to the shore; negative over water. Local coordinates. */
export function shoreDistance(x: number, z: number): number {
  let d = 1e3;
  for (const [px, pz, rx, rz] of PONDS) {
    const e = (Math.hypot((x - px) / rx, (z - pz) / rz) - 1) * Math.min(rx, rz);
    const k = Math.max(0, 5 - Math.abs(d - e)) / 5;
    d = Math.min(d, e) - k * k * 1.25;
  }
  const fine = noise(x / 3, z / 3, S + 2);
  d += noise(x / 7, z / 7, S + 1) * 1.1 + fine * 0.35;
  for (const c of channels) {
    if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) d = Math.min(d, course(c.line, x, z)[0] - CHANNEL_HALF + fine * 0.3);
  }
  return Math.min(d, Math.hypot(x - PLUNGE.x, z - PLUNGE.z) - PLUNGE.r + fine * 0.4);
}

/** The step and the spur behind it that carries the creek down from the western hill; -Infinity elsewhere. */
function stepHeight(x: number, z: number, h: number): number {
  const west = Math.max(0, STEP.x - x);
  if (west > 34 || x > STEP.x + 18 || z > 46 || z < -12) return -Infinity;
  const b = Math.hypot(Math.max(0, x - STEP.x) / STEP.rx, (z - STEP.z + west * 0.6) / (STEP.rz + west * 0.2)) * stepWobble(SAKURA.x - x, SAKURA.z - z);
  if (b >= 1) return -Infinity;
  // The walk was laid around the foot of the rock, not over it.
  return lerp(Math.min(h, STEP.top), STEP.top + west * 0.03, smoothstep(0.6, 5.5, walkDistance(x, z)) * (0.28 * smoothstep(0.96, 0.88, b) + 0.66 * smoothstep(0.8, 0.68, b) + 0.06 * smoothstep(0.6, 0.2, b)));
}

/** Ground height in local coordinates. */
export function sakuraHeight(x: number, z: number): number {
  const r = Math.hypot(x, z + 10);
  let h = LEVEL.garden + noise(x / 16, z / 16, S + 3) * 0.4;
  h += smoothstep(58, 150, r) * (6 + noise(x / 38, z / 38, S + 4) * 5.5) * (1 - 0.75 * smoothstep(60, 130, z) * smoothstep(60, 15, Math.abs(x)));
  h = Math.max(h, stepHeight(x, z, h));
  for (const f of FOXES) {
    const d = Math.hypot(x - f.x, z - f.z);
    if (f.y > LEVEL.garden && d < 16 * f.size + 6) h = lerp(f.y, h, smoothstep(7.5 * f.size + 2, 16 * f.size + 5, d));
  }
  const way = walkDistance(x, z);
  if (way < 9) h = lerp(Math.min(h, PLAZA.y + Math.max(0, h - PLAZA.y) * smoothstep(60, 110, r)), h, smoothstep(0.5, 9, way));
  const shore = shoreDistance(x, z);
  // The higher the ground, the wider water has worn its banks; under the bridges stone holds them steep.
  let bank = Math.min(15, 4.2 + Math.max(0, h + 0.85) * 1.7);
  if (shore < bank) {
    for (const b of GARDEN_BRIDGES) {
      // Only between the abutments, so that a swimmer can wade out on either side.
      const [dx, dz] = [b.b[0] - b.a[0], b.b[1] - b.a[1]];
      const aside = Math.abs((x - b.x) * dz - (z - b.z) * dx) / Math.hypot(dx, dz);
      if (aside < 4.5 && Math.hypot(x - b.x, z - b.z) < 9) bank = lerp(2.4, bank, smoothstep(1.2, 4.5, aside));
    }
    h = shore < 0 ? lerp(-3.35, -5.1, smoothstep(0, -6, shore)) : lerp(-3.35, h, smoothstep(0, bank, shore));
  }
  if (x > STEP.x - 6) h = Math.max(h, stepHeight(x, z, h));
  const court = Math.max(Math.abs(x) - PLAZA.hx, PLAZA.z0 - z, z - PLAZA.z1);
  if (court < 3) h = lerp(Math.min(h, PLAZA.y), h, smoothstep(0.5, 3, court));
  // Abutments carry the path up to both ends of the red bridge.
  for (const [ex, out] of [[BRIDGE.x0, -1], [BRIDGE.x1, 1]] as const) {
    const d = Math.hypot(Math.max(0, (ex + out * 2 - x) * out), (x - ex) * out > 2 ? x - ex - out * 2 : 0, Math.max(0, Math.abs(z - BRIDGE.z) - BRIDGE.hw));
    if (d < 4) h = lerp(Math.max(h, BRIDGE.y - 0.05), h, smoothstep(0, 4, d));
  }
  for (const n of ['pavilion', 'teahouse', 'shrine', 'torii'] as const) {
    const b = HALLS[n];
    const d = Math.max(Math.abs(x - b.x) - b.hx, Math.abs(z - b.z) - b.hz);
    if (d < 7) h = lerp(b.y, h, smoothstep(-1, 7, d));
  }
  // The ground climbs behind each retaining wall, so the wall itself hides the slope.
  for (const t of TERRACES) {
    const inside = Math.min(t.hx - Math.abs(x), t.front - z, z - t.back);
    if (inside > 0.8) h = lerp(h, t.y, smoothstep(0.8, 5, inside));
  }
  // Wooded cliffs close the valley behind the castle.
  const d = Math.hypot(x * 0.78, z + 58) * (1 + noise(x / 34, z / 34, S + 6) * 0.13 + noise(x / 11, z / 11, S + 7) * 0.035);
  const behind = smoothstep(55, -50, z);
  if (d > 84 && behind > 0) {
    const tall = 72 + noise(x / 60, z / 60, S + 8) * 30;
    // Water has cut its way through the foot of the slope.
    h += smoothstep(0, 13, shore) * behind * tall * (0.14 * smoothstep(86, 118, d) + 0.56 * smoothstep(112, 127, d) + 0.3 * smoothstep(124, 190, d));
  }
  const [off, bed] = gardenCreek(x, z);
  const reach = Math.min(15, 5 + Math.abs(h - bed) * 1.2);
  // Running water cuts itself a narrow bed with low banks.
  if (off < reach) h = lerp(bed + 0.65 * smoothstep(1, 2.8, off), h, smoothstep(2.4, reach, off));
  return h;
}

/** Long rails of red timber beside the water: x0, z0, x1, z1. */
export const RAILS: readonly (readonly [number, number, number, number])[] = [
  [-30, 72, 30, 72], [-30, 72, -30, 79], [30, 72, 30, 79], [47, 62, 49.5, 47], [-47, 62, -49.5, 47],
];
/** Red timber lanterns: x, z, scale. Height follows the ground. */
export const LAMPS: readonly (readonly [number, number, number])[] = [
  [-19, 75, 1.25], [19, 75, 1.25], [-28.5, 84, 1], [28.5, 84, 1], [-12, 104, 1], [12, 104, 1], [-9, 3, 1], [9.5, 6.5, 1],
  [4.5, 16.6, 0.9], [35.6, 16.6, 0.9], [-55, 52, 1], [55.5, 52, 1], [-49.5, 20, 1], [45, 27, 1], [-22, -1, 1], [44, 9, 0.9], [60, 11, 0.9],
  [-9, -22, 0.95], [9, -22, 0.95], [-26, 19, 0.95], [98, 12, 0.85], [-98, -8, 0.85],
];
/** Stone garden lanterns: x, z, scale. */
export const TOROS: readonly (readonly [number, number, number])[] = [
  [-41, 39.5, 1], [-24, 24, 1.1], [41, 40, 1.1], [-60, 60, 1], [60, 60, 1], [-6, 128, 1.2], [6, 128, 1.2], [-4, 150, 1.2], [12, 152, 1.2],
  [-33, 66, 1], [33, 66, 1], [-76, 45, 1], [-94, 25, 1], [-106, 0, 1], [-98, -14, 0.9], [-106, -14, 0.9], [76, 49, 1], [96, 38, 1], [99, 14, 0.9],
  [-16, -21, 1], [16, -21, 1], [-8, -45, 0.9], [8, -45, 0.9], [-8.5, -60, 1], [8.5, -60, 1], [61, 32.5, 1], [34, -8, 1], [6.5, -7.5, 0.9], [-6.5, -7.5, 0.9],
];
/** Tall silk banners: x, z, height of the pole. */
export const BANNERS: readonly (readonly [number, number, number])[] = [
  [-24, 12, 10], [27, -12, 10], [-12, -24, 9], [12, -24, 9], [-50, -24, 9], [50, -24, 9], [-24, -47, 9], [24, -47, 9], [-22, 100, 9], [22, 100, 9], [-56, 10, 9], [62, -10, 9],
];

/** Solid box in local coordinates: centre and half extents. */
export type Box = readonly [x: number, y: number, z: number, hx: number, hy: number, hz: number];

let boxCache: Box[] | undefined;
/** Collision of walls, halls, rails and lanterns. */
export function sakuraBoxes(): readonly Box[] {
  if (boxCache) return boxCache;
  const out: Box[] = [];
  const span = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
    out.push([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0) / 2, (y1 - y0) / 2, Math.abs(z1 - z0) / 2]);
  TERRACES.forEach((t, i) => {
    const low = i ? LEVEL.court - 1 : -6;
    span(-t.hx, t.hx, low, t.y, t.front - 5.5, t.front);
    for (const s of [-1, 1]) {
      span(s * t.hx, s * (t.hx - 5.5), low, t.y, t.back, t.front);
      // Parapet, open at the stairs.
      const st = STAIRS[i]!;
      span(s * (st.hw + 0.6), s * t.hx, t.y, t.y + 1, t.front - 0.9, t.front - 0.3);
      span(s * (st.hw + 0.05), s * (st.hw + 0.9), st.y0 - 1, st.y0 + 1.2, st.z0 - 0.9, st.z0);
    }
  });
  const hall = (n: Hall, hx: number, hz: number, y0: number, y1: number) => {
    const b = HALLS[n];
    out.push([b.x, b.y + (y0 + y1) / 2, b.z, hx, (y1 - y0) / 2, hz]);
  };
  hall('keep', 29, 26, 0, 6.6);
  hall('keep', 24, 20, 6.6, 60);
  for (const w of ['wing', 'wing2'] as const) { hall(w, 13.6, 9.6, 0, 3.4); hall(w, 11.5, 7.6, 3.4, 17); }
  for (const w of ['turret', 'turret2'] as const) { hall(w, 6, 6, 0, 4); hall(w, 4.4, 4.4, 4, 14); }
  for (const w of ['gallery', 'gallery2'] as const) hall(w, 19, 3.6, -1, 5.6);
  // The ceremonial gate is open in the middle.
  for (const s of [-1, 1]) span(s * 4.2, s * 14, 12, 21, -55, -45.5);
  span(-16, 16, 19.4, 22.5, -57, -43.5);
  hall('pavilion', 9, 6, -1, 0.75);
  hall('pavilion', 9.6, 6.6, 4.9, 6);
  for (const x of [-7.6, 7.6]) for (const z of [-4.6, 4.6]) out.push([HALLS.pavilion.x + x, 2, HALLS.pavilion.z + z, 0.2, 3, 0.2]);
  out.push([HALLS.pavilion.x, -0.7, HALLS.pavilion.z + 6.9, 2, 0.55, 1]);
  hall('teahouse', 7, 5, -1, 0.7);
  hall('teahouse', 5, 3.2, 0.7, 5);
  hall('shrine', 2.9, 2.6, -1, 1.1);
  hall('shrine', 1.8, 1.5, 1.1, 5);
  for (const s of [-1, 1]) out.push([s * 5, 4, HALLS.torii.z, 0.5, 6, 0.5]);
  for (const f of FOXES) out.push([f.x, f.y + 3 * f.size, f.z, 4.5 * f.size, 4.4 * f.size, 4.5 * f.size]);
  for (const [x, z, s] of LAMPS) out.push([x, sakuraHeight(x, z) + s, z, 0.45 * s, 1.4 * s, 0.45 * s]);
  for (const [x, z, s] of TOROS) out.push([x, sakuraHeight(x, z) + s * 0.9, z, 0.35 * s, 1.1 * s, 0.35 * s]);
  for (const [x, z] of BANNERS) out.push([x, sakuraHeight(x, z) + 2, z, 0.12, 2.5, 0.12]);
  return (boxCache = [...out, ...valleyBoxes()]);
}

let hullCache: number[][] | undefined;
/** Ramps under the stairs, the arched bridge and slanted rails: corner points, local. */
export function sakuraHulls(): readonly number[][] {
  if (hullCache) return hullCache;
  const out: number[][] = [];
  for (const s of STAIRS) {
    const p: number[] = [];
    for (const x of [s.x - s.hw, s.x + s.hw]) p.push(x, s.y0, s.z0, x, s.y1, s.z1 + 0.5, x, s.y1, s.z1, x, s.y0 - 1.5, s.z0, x, s.y0 - 1.5, s.z1);
    out.push(p);
  }
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = lerp(BRIDGE.x0, BRIDGE.x1, i / n);
    const b = lerp(BRIDGE.x0, BRIDGE.x1, (i + 1) / n);
    for (const [z0, z1, lo, hi] of [[-BRIDGE.hw, BRIDGE.hw, -0.5, 0], [-BRIDGE.hw - 0.15, -BRIDGE.hw + 0.1, 0, 1.1], [BRIDGE.hw - 0.1, BRIDGE.hw + 0.15, 0, 1.1]] as const) {
      const p: number[] = [];
      for (const x of [a, b]) for (const z of [z0, z1]) for (const y of [lo, hi]) p.push(x, bridgeY(x) + y, BRIDGE.z + z);
      out.push(p);
    }
  }
  for (const [x0, z0, x1, z1] of RAILS) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const nx = (-(z1 - z0) / len) * 0.12;
    const nz = ((x1 - x0) / len) * 0.12;
    const p: number[] = [];
    for (const [x, z] of [[x0, z0], [x1, z1]] as const) {
      const y = sakuraHeight(x, z);
      for (const s of [-1, 1]) for (const up of [-0.5, 1.1]) p.push(x + nx * s, y + up, z + nz * s);
    }
    out.push(p);
  }
  for (const b of ARCHES) {
    const len = Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]);
    const [dx, dz] = [(b.b[0] - b.a[0]) / len, (b.b[1] - b.a[1]) / len];
    for (let i = 0; i < n; i++) {
      for (const [s0, s1, lo, hi] of [[-b.hw, b.hw, -0.5, 0], [-b.hw - 0.15, -b.hw + 0.1, 0, 1.1], [b.hw - 0.1, b.hw + 0.15, 0, 1.1]] as const) {
        const p: number[] = [];
        for (const t of [i / n, (i + 1) / n]) for (const s of [s0, s1]) for (const y of [lo, hi]) {
          p.push(b.a[0] + dx * len * t - dz * s, archY(b, t) + y, b.a[1] + dz * len * t + dx * s);
        }
        out.push(p);
      }
    }
  }
  for (const run of fenceRuns()) {
    for (let i = 0; i < run.length - 1; i++) {
      const [a, b] = [run[i]!, run[i + 1]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [nx, nz] = [(-(b[1] - a[1]) / len) * 0.14, ((b[0] - a[0]) / len) * 0.14];
      const p: number[] = [];
      for (const e of [a, b]) for (const s of [-1, 1]) for (const up of [-1, 1.6]) p.push(e[0] + nx * s, valleyHeight(...e) + up, e[1] + nz * s);
      out.push(p);
    }
  }
  return (hullCache = out);
}

/** Distance to the nearest hall, guardian or lantern footprint; local coordinates. */
export function hallDistance(x: number, z: number): number {
  let best = Infinity;
  for (const b of Object.values(HALLS)) best = Math.min(best, Math.max(Math.abs(x - b.x) - b.hx, Math.abs(z - b.z) - b.hz));
  for (const f of FOXES) best = Math.min(best, Math.hypot(x - f.x, z - f.z) - 7 * f.size);
  for (const s of STAIRS) best = Math.min(best, Math.max(Math.abs(x - s.x) - s.hw - 1, z - s.z0, s.z1 - z));
  for (const [lx, lz] of [...LAMPS, ...TOROS, ...BANNERS]) best = Math.min(best, Math.hypot(x - lx, z - lz) - 0.5);
  return best;
}

/** True within the sight line from the arrival plaza over the pond to the castle. */
const inSight = (x: number, z: number): boolean => z < 100 && z > -18 && Math.abs(x) < 15 + (100 - z) * 0.3;

export interface GardenPlant {
  kind: 'sakura' | 'weeping' | 'bamboo' | 'cloud' | 'pine' | 'broadleaf' | 'bush' | 'rock';
  x: number;
  z: number;
  scale: number;
  tall: number;
  tint: number;
  sink: number;
}

/** What one random sample of the garden grid grows, if anything. `roll` is the species lottery. */
export function gardenPlant(x: number, z: number, roll: number, chance: number, size: number, tint: number): GardenPlant | null {
  const way = walkDistance(x, z);
  const shore = Math.min(shoreDistance(x, z), gardenCreek(x, z)[0] - 1.3);
  const hall = hallDistance(x, z);
  if (way < 1 || shore < 1.2 || hall < 1.5) return null;
  for (const t of TERRACES) {
    // Nothing may grow through a wall, and the courts are planted by hand.
    if (Math.abs(x) < t.hx + 2.5 && z < t.front + 2.5 && z > t.back - 2) return null;
  }
  const plant = (kind: GardenPlant['kind'], scale: number, sink = 0.08, tall = scale): GardenPlant => ({ kind, x, z, scale, tall, tint, sink });
  // The hills around the valley are wooded to the top, blossom mixed into the dark pines.
  if (Math.hypot(x, z + 40) > 118 && way > 2.5) {
    if (chance > 0.93) return null;
    return plant(roll < 0.07 ? 'sakura' : roll < 0.45 ? 'cloud' : roll < 0.8 ? 'broadleaf' : 'pine', 0.95 + size * 0.7);
  }
  const grove = Math.hypot((x + 104) / 40, (z + 14) / 44) + noise(x / 12, z / 12, S + 20) * 0.15;
  if (grove < 1 && chance < 0.85) return way > 1.6 && hall > 3 ? plant('bamboo', 0.85 + size * 0.5) : null;
  if (inSight(x, z)) return chance < 0.34 && way < 7 ? plant('bush', 0.17 + size * 0.15, (0.17 + size * 0.15) * 2.6) : null;
  const glade = noise(x / 26, z / 26, S + 21);
  if (way > 2.6 && hall > 4 && chance < 0.3 + glade * 0.3) {
    // Cherries like drained ground; by the water they weep or give way to pines.
    if (roll < (shore > 5 ? 0.42 : 0.12)) return plant('sakura', 0.8 + size * size * 0.75);
    if (roll < 0.54 && shore < 12) return plant('weeping', 0.85 + size * 0.45);
    if (roll < 0.92) return plant('cloud', 0.7 + size * 0.5);
    return null;
  }
  // Shrubs are clipped along paths and walls and seed themselves by the water, not out on the moss.
  if (chance > 0.72 && (way < 2.8 || hall < 4 || shore < 5)) return plant('bush', 0.16 + size * 0.2, (0.16 + size * 0.2) * 2.6);
  if (chance > 0.7 && shore < 4) return plant('rock', 0.4 + size * size * 1.3, 0.2);
  return null;
}

let setCache: GardenPlant[] | undefined;
/** Hand-composed trees, shore rocks and hedges. */
export function gardenSet(): readonly GardenPlant[] {
  if (setCache) return setCache;
  const out: GardenPlant[] = [];
  const rng = createRng(S + 30);
  const put = (kind: GardenPlant['kind'], x: number, z: number, scale: number, tall = scale, sink = 0.08, tint = rng()) =>
    out.push({ kind, x, z, scale, tall, tint, sink });
  // Blossoms that frame the arrival view; the first one reaches into the picture from the right.
  for (const [x, z, s, t] of [[3.4, 74.4, 1.15, 0.2], [-25.5, 95, 1.6, 0.4], [25.5, 95, 1.6, 0.6], [-39, 82, 1.35, 0.8], [39, 82, 1.35, 0.3], [-25, 3, 1.45, 0.5], [-38, 14, 1.3, 0.7], [-31, -9, 1.35, 0.3],
    [38, -8, 1.25, 0.6], [66, -6, 1.5, 0.4], [-56, -4, 1.6, 0.6], [64, 34, 1.4, 0.5], [-62, 34, 1.5, 0.35], [-48, -10, 1.4, 0.5], [54, -12.5, 1.3, 0.7]] as const) put('sakura', x, z, s, s, 0.08, t);
  for (const [x, z, s] of [[-30, 32, 1.15], [38, 29, 1.05], [69, 29, 1.1], [71, 2, 1.1]] as const) put('weeping', x, z, s);
  for (const [x, z, s] of [[-17, 9, 0.62], [-19.5, 15, 0.5], [41, 7, 0.55], [-41, 44.5, 0.8], [28, -11, 0.6], [-11, -14.5, 0.5], [44, -13, 0.7]] as const) put('cloud', x, z, s);
  // Both courts: clipped pines in front of the galleries, blossom beside the castle.
  for (const s of [-1, 1]) {
    for (const [x, z, k] of [[20, -36, 0.62], [32, -37, 0.75], [46, -36.5, 0.7], [58, -38, 0.8]] as const) put('cloud', s * x, z, k * (0.9 + rng() * 0.2));
    for (const [x, z, k] of [[78, -48, 1.3], [81, -66, 1.25], [78, -88, 1.35], [80, -110, 1.2]] as const) put('sakura', s * x, z, k * (0.9 + rng() * 0.2));
    for (const [x, z, k] of [[28, -50, 0.85], [56, -58, 1.15], [36, -61, 1], [62, -110, 1.1]] as const) put(x < 30 ? 'cloud' : 'sakura', s * x, z, k);
    for (let i = 0; i < 9; i++) put('bush', s * (11 + i * 5.2), -21 + rng(), 0.16, 0.13, 0.42);
  }
  // Shore rocks: clustered, biggest on the waterfall side.
  for (const [px, pz, rx, rz] of PONDS) {
    const n = Math.round((rx + rz) * 1.1);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rng() * 0.16;
      const e = 0.97 + rng() * 0.2;
      const x = px + Math.cos(a) * rx * e;
      const z = pz + Math.sin(a) * rz * e;
      const d = shoreDistance(x, z);
      const size = rng();
      // Stones stand in groups where the bank is steep, with mud and sedge between the groups.
      if (noise(x / 9, z / 9, S + 31) < -0.05) continue;
      const s = 0.25 + size * size * (x < -18 ? 1.7 : 1.1);
      if (d < -2.2 || d > 3 || walkDistance(x, z) < s + 0.3 || Math.abs(z - BRIDGE.z) < 3.4 + s || hallDistance(x, z) < s) continue;
      put('rock', x, z, s, s * (0.55 + rng() * 0.4), s * 0.2, 0.25 + rng() * 0.6);
    }
  }
  for (const [x, z, s, h] of [[-12, 62, 1.5, 1.9], [-9, 64.5, 0.9, 1.6], [24, 61, 1.7, 2], [27.5, 58, 1, 1.9], [8, 27, 1.2, 2.2]] as const) put('rock', x, z, s, h, 0.1, 0.35);
  // Boulders that carry the guardians and the waterfall.
  for (const f of FOXES.slice(0, 2)) {
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * 6.283;
      const s = 1.1 + rng() * 1.3;
      const x = f.x + Math.cos(a) * (8 + rng() * 2.2);
      const z = f.z + Math.sin(a) * (8 + rng() * 2.2);
      if (walkDistance(x, z) > s) put('rock', x, z, s, s * (0.7 + rng() * 0.4), s * 0.25, 0.45 + rng() * 0.4);
    }
    for (let i = 0; i < 16; i++) {
      const a = rng() * 6.283;
      const d = 7.5 + rng() * 5;
      put('bush', f.x + Math.cos(a) * d, f.z + Math.sin(a) * d, 0.17 + rng() * 0.14, 0.16 + rng() * 0.12, 0.5);
    }
  }
  for (const [x, z, s] of [[-57.2, 34, 1.7], [-58, 22.6, 1.9], [-51.2, 24.6, 1], [-54.6, 34.4, 0.9], [-55, 32.6, 0.6], [-41.2, 29.9, 0.8], [-38.5, 39, 1.2], [-35.8, 32.2, 1.5], [43.5, 38.8, 0.8], [54.5, 31.4, 0.7], [85.4, 33, 0.7], [79, 44.6, 0.8]] as const) put('rock', x, z, s, s * 0.85, s * 0.2, 0.6);
  // Flowering hedges along the ponds.
  for (let i = 0; i < 110; i++) {
    const [px, pz, rx, rz] = PONDS[i % 4]!;
    const a = rng() * 6.283;
    const e = 1.12 + rng() * 0.28;
    const x = px + Math.cos(a) * rx * e;
    const z = pz + Math.sin(a) * rz * e;
    const s = 0.13 + rng() * 0.16;
    if (shoreDistance(x, z) > 1.8 && gardenCreek(x, z)[0] > 2 && walkDistance(x, z) > 0.8 && hallDistance(x, z) > 0.8) put('bush', x, z, s, s, s * 2.6);
  }
  // Stones the creeks have washed free, gathered in riffles with open banks between them.
  for (const line of GARDEN_CREEKS) for (let k = 0; k < line.length - 1; k++) {
    const [[ax, az], [bx, bz]] = [line[k]!, line[k + 1]!];
    const len = Math.hypot(bx - ax, bz - az);
    for (let d = 0; d < len; d += 1.1) {
      const t = (d + rng()) / len;
      const off = (rng() < 0.5 ? -1 : 1) * (0.95 + rng() * 1.1);
      const s = 0.16 + rng() ** 3 * 0.75;
      const x = ax + (bx - ax) * t - ((bz - az) / len) * off;
      const z = az + (bz - az) * t + ((bx - ax) / len) * off;
      if (noise(x / 5, z / 5, S + 33) < 0 || walkDistance(x, z) < s + 0.4 || shoreDistance(x, z) < 1 || Math.hypot(x - STEP.x, z - STEP.z) < 13) continue;
      put('rock', x, z, s, s * (0.5 + rng() * 0.3), s * 0.25, 0.3 + rng() * 0.4);
    }
  }
  return (setCache = out);
}

/** Cascades in local coordinates: from, to, width. Heights follow the ground. */
export const FALLS = [
  { x0: 66, z0: -212, x1: 54, z1: -166, width: 15 },
  { x0: -112, z0: -150, x1: -92, z1: -122, width: 10 },
  { x0: 160, z0: -70, x1: 128, z1: -62, width: 6 },
] as const;
export const POND_LEVEL = WATER_Y;

/** Surface kinds shared by the model builder and the building shader. */
export const SURFACE = { plaster: 0, tile: 1, timber: 2, ashlar: 3, gold: 4, lattice: 5, flagstone: 6, carved: 7, rafters: 8 } as const;
/** Packing of metre-scale texture coordinates into 16 bits. */
export const UV_RANGE = 128;
