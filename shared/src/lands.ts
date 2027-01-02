import { WATER_Y, WORLD_SEED } from './constants';
import { EARTH, EARTH_CLIMATE, EARTH_HEIGHTS, EARTH_RIVERS, EARTH_ROWS } from './earth';
import { clamp, lerp, smoothstep } from './math';
import { wildness } from './terrain';
import { fbm, noise, ridged } from './noise';

/**
 * The world is Asia in miniature: its real coastline, seas, ranges, great rivers and climates. Players arrive
 * among the cliffs of Sichuan, whose land is shaped in terrain.ts. They may walk the squares within WORLD
 * (constants.ts); the rest of the continent is only seen from there. North is -Z. One degree of longitude is DEGREE metres, in the Miller projection.
 */
const DEGREE = 60;
const miller = (lat: number): number => (1.25 * Math.log(Math.tan(Math.PI / 4 + (0.4 * lat * Math.PI) / 180)) * 180) / Math.PI;
/** Where the origin lies: longitude, and latitude in units of the projection. */
const [LON, LAT] = [104, miller(33)];
type Point = readonly [x: number, z: number];
/** A place on Earth in metres. */
export const geo = (lon: number, lat: number): Point => [(lon - LON) * DEGREE, (LAT - miller(lat)) * DEGREE];

const S = WORLD_SEED + 900;

/** Metres per cell of the chart. */
const STEP = EARTH.cell * DEGREE;
const [WEST, NORTH] = [(EARTH.west - LON) * DEGREE, (LAT - EARTH.top) * DEGREE];
let chart: Float32Array | undefined;
/** Turns the chart of land and water into metres to the nearest coast, positive on land. */
function measure(): Float32Array {
  const { cols, rows } = EARTH;
  const land = new Uint8Array(cols * rows);
  EARTH_ROWS.split(',').forEach((row, j) => {
    let [at, on] = [0, 0];
    for (const run of row ? row.split(' ') : []) {
      const n = parseInt(run, 36);
      if (on) land.fill(1, j * cols + at, j * cols + at + n);
      at += n;
      on ^= 1;
    }
    if (on) land.fill(1, j * cols + at, (j + 1) * cols);
  });
  // Two sweeps over the grid carry the distance to the nearest cell of the other kind along.
  const far = (kind: number): Float32Array => {
    const d = new Float32Array(cols * rows);
    for (let i = 0; i < d.length; i++) d[i] = land[i] === kind ? 0 : 1e6;
    const slant = Math.SQRT2;
    for (let j = 0; j < rows; j++) for (let c = 0, i = j * cols; c < cols; c++, i++) {
      let v = d[i]!;
      if (v === 0) continue;
      if (c) v = Math.min(v, d[i - 1]! + 1);
      if (j) {
        v = Math.min(v, d[i - cols]! + 1);
        if (c) v = Math.min(v, d[i - cols - 1]! + slant);
        if (c < cols - 1) v = Math.min(v, d[i - cols + 1]! + slant);
      }
      d[i] = v;
    }
    for (let j = rows - 1; j >= 0; j--) for (let c = cols - 1, i = j * cols + c; c >= 0; c--, i--) {
      let v = d[i]!;
      if (v === 0) continue;
      if (c < cols - 1) v = Math.min(v, d[i + 1]! + 1);
      if (j < rows - 1) {
        v = Math.min(v, d[i + cols]! + 1);
        if (c < cols - 1) v = Math.min(v, d[i + cols + 1]! + slant);
        if (c) v = Math.min(v, d[i + cols - 1]! + slant);
      }
      d[i] = v;
    }
    return d;
  };
  const [out, toSea] = [far(1), far(0)];
  for (let i = 0; i < out.length; i++) out[i] = (land[i] ? toSea[i]! - 0.5 : 0.5 - out[i]!) * STEP;
  return (chart = out);
}

/** Straits too narrow for the chart are opened by hand: Hormuz, Singapore, Sunda, Bali, Lombok, Hainan, Palk, Korea and San Bernardino. */
const STRAITS = ([[56.5, 26.5, 15], [103.8, 1.2, 10], [105.8, -5.95, 14], [114.45, -8.25, 9], [115.75, -8.6, 12], [110.1, 20.15, 11], [79.6, 9.6, 13], [129.2, 34.9, 30], [124.2, 12.6, 9]] as const).map(([lon, lat, r]) => [...geo(lon, lat), r] as const);

const shore = { inland: 0 };
/** Metres from the coast: positive on land, negative at sea. The result is reused by the next call. */
export function shoreAt(x: number, z: number): Readonly<typeof shore> {
  // No coast is near the place of arrival.
  if (x * x + z * z < 400 * 400) {
    shore.inland = 130;
    return shore;
  }
  const d = chart ?? measure();
  const wx = x + noise(x / 97, z / 97, S) * 4 + noise(x / 31, z / 31, S + 1) * 4;
  const wz = z + noise(x / 97, z / 97, S + 2) * 4 + noise(x / 31, z / 31, S + 3) * 4;
  const gx = clamp((wx - WEST) / STEP - 0.5, 0, EARTH.cols - 1.001);
  const gz = clamp((wz - NORTH) / STEP - 0.5, 0, EARTH.rows - 1.001);
  const at = Math.floor(gz) * EARTH.cols + Math.floor(gx);
  const [u, v] = [gx % 1, gz % 1];
  let inland = (d[at]! * (1 - u) + d[at + 1]! * u) * (1 - v) + (d[at + EARTH.cols]! * (1 - u) + d[at + EARTH.cols + 1]! * u) * v;
  for (const [sx, sz, r] of STRAITS) if (Math.abs(x - sx) < 90 && Math.abs(z - sz) < 90) inland = Math.min(inland, Math.hypot(x - sx, z - sz) - r);
  shore.inland = inland;
  return shore;
}

/** How much of a place is left to the Earth: 0 in the glen of arrival and its cliffs, 1 beyond them. */
export const wilds = (x: number, z: number): number => smoothstep(1, 1.3, Math.hypot(x / (x < 0 ? 265 : 340), z / (z < 0 ? 460 : 235)) + noise(x / 90, z / 90, S + 21) * 0.1);

/** Lake Baikal. */
export const LAKE = (([x, z]) => ({ x, z }))(geo(107.9, 53.35));
/** The bamboo sea of Zhejiang. */
export const GROVE = (([x, z]) => ({ x, z }))(geo(118.9, 29.3));

/** The climates of the Earth; what is left over is temperate country. */
export interface Climate { desert: number; steppe: number; savanna: number; jungle: number; taiga: number; alpine: number }
/** In the order of EARTH_CLIMATE, after the temperate kind. */
export const KINDS: readonly (keyof Climate)[] = ['desert', 'steppe', 'savanna', 'jungle', 'taiga', 'alpine'];
const climate: Climate = { desert: 0, steppe: 0, savanna: 0, jungle: 0, taiga: 0, alpine: 0 };
const bare: Climate = { ...climate };
let [lastX, lastZ] = [NaN, NaN];
let zones: Uint8Array | undefined;
/** The climate of a place; the weights sum to at most one. The result is reused by the next call. */
export function climateAt(x: number, z: number): Readonly<Climate> {
  if (x === lastX && z === lastZ) return climate;
  const wild = wilds(x, z);
  if (wild === 0) return bare;
  [lastX, lastZ] = [x, z];
  if (!zones) {
    zones = new Uint8Array(WIDE * TALL);
    let i = 0;
    for (const row of EARTH_CLIMATE.split(',')) for (const run of row.split(' ')) {
      const n = parseInt(run.slice(1), 36);
      zones.fill(+run[0]!, i, i += n);
    }
  }
  // Borders wander a little, so that the cells of the chart never show.
  const wx = x + noise(x / 120, z / 120, S + 20) * 26 + noise(x / 37, z / 37, S + 22) * 9;
  const wz = z + noise(x / 120, z / 120, S + 23) * 26 + noise(x / 37, z / 37, S + 24) * 9;
  const gx = clamp((wx - WEST) / (STEP * 2) - 0.5, 1, WIDE - 2.001);
  const gz = clamp((wz - NORTH) / (STEP * 2) - 0.5, 1, TALL - 2.001);
  const [i, j, u, v] = [Math.floor(gx), Math.floor(gz), gx % 1, gz % 1];
  for (const k of KINDS) climate[k] = 0;
  const part = (t: number, b: number) => (b === 0 ? (1 - t) ** 3 : b === 1 ? 3 * t ** 3 - 6 * t * t + 4 : b === 2 ? 1 + 3 * t + 3 * t * t - 3 * t ** 3 : t ** 3) / 6;
  for (let b = 0; b < 4; b++) {
    const w = part(v, b) * wild;
    for (let a = 0; a < 4; a++) {
      const kind = zones[(j - 1 + b) * WIDE + i - 1 + a]!;
      if (kind) climate[KINDS[kind - 1]!] += w * part(u, a);
    }
  }
  return climate;
}

/** Rivers in short pieces, so that only those nearby are measured. */
interface Reach { half: number; line: readonly Point[]; x: number; z: number; r: number }
function reach(half: number, line: readonly Point[]): Reach {
  const [x, z] = line[line.length >> 1]!;
  return { half, line, x, z, r: Math.max(...line.map((p) => Math.hypot(p[0] - x, p[1] - z))) + half + 7 };
}
let reaches: readonly Reach[] | undefined;
/** River Valley lies on the Amur: its springs come from the west, and an arm runs north to the Lena. */
const ARMS: readonly Reach[] = [
  reach(13, [[1067, -1675], [1060, -1695], geo(121.3, 58.1)]),
  reach(11, [geo(121.3, 58.1), geo(120.3, 59.4), geo(119.4, 60.7)]),
  reach(11, [[860, -1173], [820, -1160], geo(116.9, 49.9)]),
  reach(7, [geo(116.9, 49.9), geo(114.6, 50.7), geo(112.3, 49.7)]),
  reach(11, [[1720, -1250], [1755, -1225], [1790, -1160], geo(135.1, 48.5)]),
];
function rivers(): readonly Reach[] {
  const all: Reach[] = [...ARMS];
  for (const course of EARTH_RIVERS.split(',')) {
    const [half, ...at] = course.split(' ').map(Number);
    const line: Point[] = [];
    for (let i = 0; i < at.length; i += 2) line.push(geo(at[i]!, at[i + 1]!));
    for (let i = 0; i < line.length - 1; i += 3) all.push(reach(half! * 1.3, line.slice(i, i + 4)));
  }
  return all;
}
/** Water holes of the deserts and the grassland. */
const OASES = ([[57, 32, 20], [63, 29.5, 15], [77, 19, 22], [79.5, 15.5, 15], [94.7, 40.1, 15], [103, 41.8, 12]] as const)
  .map(([lon, lat, r]) => [...geo(lon, lat), r] as const);

const along = (line: readonly Point[], x: number, z: number): number => {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i]!;
    const [dx, dz] = [line[i + 1]![0] - ax, line[i + 1]![1] - az];
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
  }
  return Math.sqrt(best);
};
/** Lines near a point, looked up by squares of the world so that nobody measures them all. */
function nearby<T extends { line: readonly Point[] }>(all: () => readonly T[], reach: (t: T) => number): (x: number, z: number) => readonly T[] {
  const SIDE = 128;
  const squares = new Map<number, T[]>();
  return (x, z) => {
    const [i, j] = [Math.floor(x / SIDE), Math.floor(z / SIDE)];
    const key = i * 65536 + j;
    let list = squares.get(key);
    if (!list) squares.set(key, (list = all().filter((t) => along(t.line, (i + 0.5) * SIDE, (j + 0.5) * SIDE) < SIDE * 0.71 + reach(t))));
    return list;
  };
}
const BANK = 70;
const riversNear = nearby(() => (reaches ??= rivers()), () => BANK + 50);

/** Metres to the edge of the nearest river or lake; negative in the water. */
export function streamAt(x: number, z: number): number {
  let best = Infinity;
  const near = riversNear(x, z);
  if (!near.length) return best;
  const wx = x + noise(x / 62, z / 62, S + 41) * 7;
  const wz = z + noise(x / 62, z / 62, S + 42) * 7;
  for (const r of near) if (Math.hypot(x - r.x, z - r.z) - r.r < Math.min(best, BANK + 50)) best = Math.min(best, along(r.line, wx, wz) - r.half);
  return best;
}
/** Digs their beds. */
export function carve(x: number, z: number, h: number): number {
  const d = streamAt(x, z);
  return d > BANK ? h : Math.min(h, lerp(-6, lerp(WATER_Y + 1.3, h, smoothstep(7, BANK, d)), smoothstep(-6, 5, d)));
}

/** Metres to the edge of the nearest fresh water. */
export function oasisDistance(x: number, z: number): number {
  let d = streamAt(x, z);
  for (const [cx, cz, r] of OASES) if (Math.abs(x - cx) < 250 && Math.abs(z - cz) < 250) d = Math.min(d, Math.hypot(x - cx, z - cz) - r + noise(x / 17, z / 17, S + 40) * 5);
  return d;
}

/** Game metres for a metre of height on land, and for a metre of depth at sea. */
const [RISE, DEPTH] = [0.03, 0.018];
let relief: Float32Array | undefined;
const [WIDE, TALL] = [Math.ceil(EARTH.cols / 2), Math.ceil(EARTH.rows / 2)];
const level = { y: 0, slope: 0 };
/** Real height above the sea in metres, negative at sea, and how steeply it changes per metre of the game. The result is reused. */
export function elevationAt(x: number, z: number): Readonly<typeof level> {
  if (!relief) {
    relief = new Float32Array(WIDE * TALL);
    const digit = (i: number) => {
      const c = EARTH_HEIGHTS.charCodeAt(i);
      return c > 96 ? c - 71 : c === 95 ? 63 : c > 64 ? c - 65 : c > 47 ? c + 4 : 62;
    };
    for (let i = 0; i < relief.length; i++) relief[i] = (digit(i * 2) * 64 + digit(i * 2 + 1)) * 4 - 8000;
  }
  const gx = clamp((x - WEST) / (STEP * 2) - 0.5, 1, WIDE - 2.001);
  const gz = clamp((z - NORTH) / (STEP * 2) - 0.5, 1, TALL - 2.001);
  const [i, j, u, v] = [Math.floor(gx), Math.floor(gz), gx % 1, gz % 1];
  // A cubic spline, so that no edges of the grid show in the ground.
  const [u0, u1, u2, u3] = [(1 - u) ** 3 / 6, (3 * u ** 3 - 6 * u * u + 4) / 6, (1 + 3 * u + 3 * u * u - 3 * u ** 3) / 6, u ** 3 / 6];
  const [v0, v1, v2, v3] = [(1 - v) ** 3 / 6, (3 * v ** 3 - 6 * v * v + 4) / 6, (1 + 3 * v + 3 * v * v - 3 * v ** 3) / 6, v ** 3 / 6];
  const [d0, d1, d2, d3] = [-((1 - u) ** 2) / 2, (3 * u * u - 4 * u) / 2, (1 + 2 * u - 3 * u * u) / 2, (u * u) / 2];
  const [e0, e1, e2, e3] = [-((1 - v) ** 2) / 2, (3 * v * v - 4 * v) / 2, (1 + 2 * v - 3 * v * v) / 2, (v * v) / 2];
  const r = relief;
  let [y, sx, sz] = [0, 0, 0];
  for (let b = 0; b < 4; b++) {
    const k = (j - 1 + b) * WIDE + i;
    const [p, q, s, t] = [r[k - 1]!, r[k]!, r[k + 1]!, r[k + 2]!];
    const line = p * u0 + q * u1 + s * u2 + t * u3;
    y += line * (b === 0 ? v0 : b === 1 ? v1 : b === 2 ? v2 : v3);
    sx += (p * d0 + q * d1 + s * d2 + t * d3) * (b === 0 ? v0 : b === 1 ? v1 : b === 2 ? v2 : v3);
    sz += line * (b === 0 ? e0 : b === 1 ? e1 : b === 2 ? e2 : e3);
  }
  level.y = y;
  level.slope = Math.hypot(sx, sz) / (STEP * 2);
  return level;
}

/** What the real height of a place adds to the ground; steep country breaks up into ridges. */
export function liftAt(x: number, z: number): number {
  const { y, slope } = elevationAt(x, z);
  if (y <= 0) return 0;
  const ridge = ridged((x + z * 0.55) / 190 + noise(x / 130, z / 130, S + 76) * 0.3, (z - x * 0.55) / 190, 4, S + 71) - 0.35;
  return Math.max(y * RISE * 0.45, y * RISE + ridge * Math.min(95, slope * RISE * 130 + y * RISE * 0.45));
}
/** How far high country reaches above its feet: 0 in the lowlands and where the ground of the first lands rules. */
export const rangeAt = (x: number, z: number): number => Math.max(0, elevationAt(x, z).y * RISE * wildness(x, z) - 38);
/** How much of the ground lies under lasting snow, `n` wanders around 0. */
export const snowAt = (x: number, y: number, z: number, n = 0): number => (y > 50 ? smoothstep(-16, 14, y + n * 16 - snowLine(z)) * smoothstep(12, 40, rangeAt(x, z)) : 0);
/** Height of the lasting snow: high in the south, low in the north. */
export const snowLine = (z: number): number => lerp(66, 146, smoothstep(-1700, 100, z));

/** The sea floor: shallow shelves, and deeps off them as on the Earth. */
export const seaBed = (x: number, z: number, inland: number): number =>
  WATER_Y - 3.5 - Math.max(0, -elevationAt(x, z).y) * DEPTH * smoothstep(-15, -110, inland) + noise(x / 90, z / 90, S + 50) * 0.7;

/** Ground of each climate on top of `lift`, blended over `h`, the ground of temperate country. */
export function farHeight(x: number, z: number, h: number, c: Readonly<Climate>, inland: number, lift: number): number {
  const rest = 1 - c.desert - c.steppe - c.savanna - c.jungle - c.taiga - c.alpine;
  // Hollows stay dry here; the lakes have places of their own.
  let sum = (h < 0.5 ? 0.5 + (h - 0.5) * 0.2 : h) * rest + lift * (1 - rest);
  if (c.desert > 0) {
    const crest = 1 - Math.abs(noise(x / 85 + noise(x / 60, z / 60, WORLD_SEED + 20) * 0.5, z / 190 + noise(x / 130, z / 130, S + 55) * 0.55, WORLD_SEED + 21));
    sum += c.desert * (8 + fbm(x / 320, z / 320, 2, WORLD_SEED + 22) * 14 + crest * crest * 11);
  }
  if (c.savanna > 0) {
    // Flat-topped hills here and there.
    const [hx, hz] = [x / 150 + noise(x / 75, z / 75, S + 65) * 0.45, z / 150 + noise(x / 75, z / 75, S + 66) * 0.45];
    const hill = noise(hx, hz, S + 62) + noise(x / 31, z / 31, S + 63) * 0.16;
    sum += c.savanna * (6 + fbm(x / 390, z / 390, 3, S + 60) * 12 + noise(x / 52, z / 52, S + 61) * 0.7 + smoothstep(0.55, 0.68, hill) * (16 + noise(x / 70, z / 70, S + 64) * 4) * smoothstep(60, 150, inland));
  }
  if (c.steppe > 0) sum += c.steppe * (5 + fbm(x / 340, z / 340, 3, S + 70) * 11 + noise(x / 60, z / 60, S + 72) * 0.8);
  if (c.taiga > 0) sum += c.taiga * (4.5 + fbm(x / 210, z / 210, 3, S + 73) * 12 + noise(x / 34, z / 34, S + 74) * 0.7);
  if (c.alpine > 0) sum += c.alpine * (3 + fbm(x / 165, z / 165, 3, S + 75) * 9);
  if (c.jungle > 0) sum += c.jungle * (4 + noise(x / 26, z / 26, S + 90) + smoothstep(25, 120, inland) * (6 + fbm(x / 120, z / 120, 3, S + 92) * 22));
  if (c.desert + c.savanna > 0) {
    const d = oasisDistance(x, z);
    if (d < 110) sum = lerp(Math.min(sum, lerp(-6.5, WATER_Y + 1.5, smoothstep(-13, 4, d))), sum, smoothstep(6, 110, d));
  }
  return carve(x, z, sum);
}

/** Lets a land fall off into the sea. */
export function coast(x: number, z: number, h: number, inland: number): number {
  if (inland > 24) return h;
  const sea = seaBed(x, z, inland);
  return inland > -13 ? lerp(sea, h, smoothstep(-13, 24, inland)) : sea;
}
