import { realmLava } from './realms';
import { WATER_Y, WORLD_SEED } from './constants';
import { EARTH, EARTH_CLIMATE, EARTH_HEIGHTS, EARTH_RIVERS, EARTH_ROWS } from './earth';
import { clamp, lerp, smoothstep } from './math';
import { wildness } from './terrain';
import { fbm, hash2, noise, ridged } from './noise';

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

const wander = (x: number, z: number): number => noise(x / 230, z / 230, S + 27) * 110 + noise(x / 90, z / 90, S + 25) * 46 + noise(x / 30, z / 30, S + 26) * 14;
/** Borders of the two lands that are none of the Earth's. They follow rivers, ridges and the coast of the mainland. */
const DEMON_BORDER = [[-3500, -2800], [-1560, -2800], [-1620, -2520], [-1440, -2350], [-1540, -2170], [-1430, -2010], [-1590, -1850], [-1800, -1880], [-1950, -1710], [-2160, -1750], [-2270, -1560], [-2540, -1430], [-2760, -1500], [-2960, -1390], [-3500, -1440]] as const;
const ICE_BORDER = [[120, -2800], [200, -2480], [70, -2290], [230, -2110], [190, -1960], [360, -1900], [520, -1985], [690, -1880], [860, -1990], [1040, -1930], [1190, -2010], [1380, -1900], [1560, -1930], [1690, -1760], [1830, -1580], [1940, -1430], [2090, -1350], [2240, -1360], [2260, -1560], [2190, -1690], [2400, -1880], [3200, -1880], [3200, -2800]] as const;
/** Distance to a border, less than 0 inside. */
function within(border: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  let inside = false;
  for (let i = 0, j = border.length - 1; i < border.length; j = i++) {
    const [ax, az] = border[i]!;
    const [bx, bz] = border[j]!;
    const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)));
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside ? -best : best;
}
const demonDistance = (x: number, z: number): number => (x > -300 || z > -400 ? 9999 : within(DEMON_BORDER, x, z) + wander(x, z));
/** Islands across the strait, such as Sakhalin, keep their own climate. */
const iceDistance = (x: number, z: number): number => (x < -1000 || z > -450 || (x > 2244 && z > -1660) ? 9999 : within(ICE_BORDER, x, z) + wander(x, z));
/** Snow on the ground, 0..1: whole where frost never leaves, then drifts and patches, then none. */
export function frostAt(x: number, z: number): number {
  const d = iceDistance(x, z);
  if (d > 400) return 0;
  // Turned against the grid, and drawn out by the wind.
  const [u, v] = [x * 0.82 + z * 0.57 + noise(x / 24, z / 24, S + 29) * 9, z * 0.82 - x * 0.57 + noise(x / 27, z / 27, S + 30) * 9];
  return smoothstep(0.42, 0.66, smoothstep(360, -60, d) * 1.1 + noise(u / 41, v / 29, S + 28) * 0.26 + noise(u / 13, v / 9, S + 31) * 0.15 + noise(v / 4.3, u / 4.9, S + 32) * 0.06);
}

/** The coral gardens of the Maldives in the Indian Ocean. */
export const REEF = (([x, z]) => ({ x, z, radius: 330 }))(geo(73.2, 3.4));
/** Sandy islets on the reef: offset and radius. */
const CAYS = [[0, 0, 24], [-118, -84, 15], [104, 122, 17], [132, -96, 11]] as const;
/** 1 among the corals, 0 in the open sea. */
export const reefAt = (x: number, z: number): number => {
  const d = Math.hypot(x - REEF.x, z - REEF.z);
  if (d > 470) return 0;
  // Drawn out from north to south, and frayed by the currents.
  const long = Math.hypot((x - REEF.x) * 1.32, (z - REEF.z) * 0.9);
  return smoothstep(345, 225, long + noise(x / 150, z / 150, S + 90) * 105 + noise(x / 60, z / 60, S + 91) * 48) * smoothstep(470, 400, d);
};
/** The floor of the reef: gardens on the heights, knolls of old coral, and valleys of sand between them. */
function reefBed(x: number, z: number): number {
  const valley = smoothstep(0.2, 0.02, Math.abs(noise(x / 120 + noise(x / 60, z / 60, S + 92) * 0.3, z / 120, S + 93)));
  const knoll = smoothstep(0.25, 0.62, noise(x / 21, z / 21, S + 94)) * (3.4 + noise(x / 9, z / 9, S + 95) * 1.2);
  let depth = 8 + fbm(x / 95, z / 95, 3, S + 96) * 6 + valley * 8 - knoll * (1 - valley) + noise(x / 7, z / 7, S + 97) * 0.35;
  let dry = 0;
  for (const [cx, cz, r] of CAYS) dry = Math.max(dry, smoothstep(r * 2.6, r * 0.25, Math.hypot(x - REEF.x - cx, z - REEF.z - cz) + noise(x / 19, z / 19, S + 98) * r * 0.25));
  depth = Math.max(2.4, depth);
  return WATER_Y + lerp(-depth, 2.1, dry);
}

/** The climates of the Earth; what is left over is temperate country. */
export interface Climate { desert: number; steppe: number; savanna: number; jungle: number; taiga: number; alpine: number; demon: number; ice: number }
/** In the order of EARTH_CLIMATE, after the temperate kind; the demon land and the ice are none of the Earth's. */
export const KINDS: readonly (keyof Climate)[] = ['desert', 'steppe', 'savanna', 'jungle', 'taiga', 'alpine', 'demon', 'ice'];
const climate: Climate = { desert: 0, steppe: 0, savanna: 0, jungle: 0, taiga: 0, alpine: 0, demon: 0, ice: 0 };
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
  const cover = (zone: keyof Climate, w: number) => {
    if (w <= 0) return;
    for (const k of KINDS) climate[k] *= 1 - w;
    climate[zone] += w;
  };
  // Every land passes slowly into the next: from ashes over red and barren earth, sand and dry grass to the green,
  // and from the ice over frozen ground to the last trees.
  const heat = demonDistance(x, z);
  if (heat < 1000) {
    cover('steppe', smoothstep(580, 340, heat));
    cover('desert', smoothstep(330, 140, heat));
    cover('demon', smoothstep(150, -140, heat));
  }
  const cold = iceDistance(x, z);
  if (cold < 1000) {
    cover('taiga', smoothstep(660, 410, cold));
    cover('alpine', smoothstep(410, 190, cold));
    cover('ice', smoothstep(120, -120, cold));
  }
  if (Math.hypot(x - REEF.x, z - REEF.z) < 420) cover('jungle', 1);
  return climate;
}

/** Rivers in short pieces, so that only those nearby are measured. */
interface Reach { half: number; /** Gentle valleys count as nearer than they are. */ wide?: boolean; line: readonly Point[]; x: number; z: number; r: number }
function reach(half: number, line: readonly Point[]): Reach {
  const [x, z] = line[line.length >> 1]!;
  return { half, line, x, z, r: Math.max(...line.map((p) => Math.hypot(p[0] - x, p[1] - z))) + half + 7 };
}
let reaches: readonly Reach[] | undefined;
/** River Valley lies on the Amur: its springs come from the west, and another arm brings the meltwater of the north. */
const ARMS: readonly Reach[] = [
  reach(13, [[1067, -1675], [1060, -1695], [1058, -1712]]),
  reach(11, [[860, -1173], [820, -1160], geo(116.9, 49.9)]),
  reach(7, [geo(116.9, 49.9), geo(114.6, 50.7), geo(112.3, 49.7)]),
  reach(11, [[1720, -1250], [1755, -1225], [1790, -1160], geo(135.1, 48.5)]),
  // Salt lakes, where the rivers of the western steppe run dry before the burnt country.
  reach(20, [[-1745, -1556], [-1790, -1596], [-1812, -1632]]), reach(12, [[-1790, -1596], [-1838, -1588]]),
  reach(17, [[-1262, -1890], [-1290, -1926], [-1282, -1968]]), reach(10, [[-1290, -1926], [-1330, -1938]]),
];
/** Meltwater of the ice land, from the peaks down: half the width at the spring and at the mouth, and the way between. Side streams end in the larger ones. */
const MELT: readonly (readonly [from: number, to: number, line: readonly Point[]])[] = [
  [1.5, 9, [[2440, -2330], [2350, -2270], [2270, -2295], [2190, -2235], [2110, -2250], [2040, -2170], [1950, -2165], [1890, -2075], [1800, -2070], [1740, -1985], [1660, -1990], [1570, -1940], [1480, -1965], [1390, -1890], [1290, -1905], [1210, -1835], [1120, -1850], [1066, -1790]]],
  [1.5, 13, [[1450, -2350], [1350, -2270], [1270, -2290], [1190, -2200], [1110, -2190], [1080, -2100], [1000, -2040], [1030, -1950], [990, -1870], [1066, -1790], [1058, -1705]]],
  [1.5, 5, [[790, -2370], [860, -2290], [950, -2280], [1000, -2200], [1080, -2100]]],
  [1.5, 11, [[830, -2130], [740, -2190], [650, -2140], [560, -2200], [470, -2130], [370, -2160], [290, -2070], [190, -2080], [110, -2000], [0, -2010], [-90, -1950]]],
  [1.5, 5, [[560, -2390], [500, -2310], [540, -2250], [470, -2130]]],
  [1.5, 5, [[1690, -2420], [1760, -2330], [1850, -2320], [1880, -2240], [1950, -2165]]],
  [1.5, 4.5, [[2210, -1990], [2120, -2060], [2060, -2050], [1980, -2100], [1890, -2075]]],
  [2, 14, [[2560, -2500], [2520, -2390], [2590, -2320], [2560, -2240], [2630, -2170], [2590, -2100], [2650, -2040], [2625, -1940]]],
  [1.5, 5, [[2770, -2340], [2700, -2280], [2695, -2205], [2630, -2170]]],
  [8, 16, [[2167, -1364], [2190, -1410], [2165, -1460], [2195, -1520], [2160, -1580], [2135, -1660]]],
];
/** Rounds a way off and lets it swing from side to side, as running water does, and widens it towards the mouth. */
function melt(out: Reach[], from: number, to: number, line: readonly Point[]): void {
  const way: Point[] = [];
  const at = (i: number): Point => line[clamp(i, 0, line.length - 1)]!;
  let run = 0;
  for (let i = 0; i < line.length - 1; i++) for (let k = 0; k < 8; k++) {
    const t = k / 8;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const p = [0, 1].map((n) => 0.5 * (2 * b[n]! + (c[n]! - a[n]!) * t + (2 * a[n]! - 5 * b[n]! + 4 * c[n]! - d[n]!) * t * t + (3 * b[n]! - a[n]! - 3 * c[n]! + d[n]!) * t ** 3)) as [number, number];
    const len = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const whole = (i + t) / (line.length - 1);
    const swing = Math.sin((run + t * len) / 17) * 9 * smoothstep(0, 0.1, whole) * smoothstep(1, 0.93, whole);
    way.push([p[0] - ((c[1] - b[1]) / len) * swing, p[1] + ((c[0] - b[0]) / len) * swing]);
    if (k === 7) run += len;
  }
  way.push(line[line.length - 1]!);
  for (let i = 0; i < way.length - 1; i += 3) out.push({ ...reach(lerp(from, to, (i / way.length) ** 0.8), way.slice(i, i + 4)), wide: true });
}
function rivers(): readonly Reach[] {
  const all: Reach[] = [...ARMS];
  for (const [from, to, line] of MELT) melt(all, from, to, line);
  for (const course of EARTH_RIVERS.split(',')) {
    const [half, ...at] = course.split(' ').map(Number);
    const line: Point[] = [];
    for (let i = 0; i < at.length; i += 2) line.push(geo(at[i]!, at[i + 1]!));
    for (let i = 0; i < line.length - 1; i += 3) {
      const r = reach(half! * 1.3, line.slice(i, i + 4));
      const cut = (r.x > 1600 && r.z < -1360) || (r.z < -1250 && ((r.x < -900 && within(DEMON_BORDER, r.x, r.z) < 190) || (r.x > -60 && within(ICE_BORDER, r.x, r.z) < 210)));
      if (!cut) all.push(r);
    }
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
/** Glaciers wore broad and gentle valleys. */
const SOFT = 0.42;
const riversNear = nearby(() => (reaches ??= rivers()), (r) => (r.wide ? BANK / SOFT : BANK) + 50);

/** Metres to the edge of the nearest river or lake; negative in the water. */
export function streamAt(x: number, z: number): number {
  let best = Infinity;
  const near = riversNear(x, z);
  if (!near.length) return best;
  const wx = x + noise(x / 62, z / 62, S + 41) * 7;
  const wz = z + noise(x / 62, z / 62, S + 42) * 7;
  for (const r of near) {
    const soft = r.wide ? SOFT : 1;
    if ((Math.hypot(x - r.x, z - r.z) - r.r) * soft >= Math.min(best, BANK + 50)) continue;
    const d = along(r.line, wx, wz) - r.half;
    best = Math.min(best, d > 4 ? 4 + (d - 4) * soft : d);
  }
  return best;
}
/** Digs their beds. */
export function carve(x: number, z: number, h: number): number {
  const d = streamAt(x, z);
  return d > BANK ? h : Math.min(h, lerp(-6, lerp(WATER_Y + 1.3, h, smoothstep(7, BANK, d)), smoothstep(-6, 5, d)));
}

/** How far a place lies from the line that the gorges of the demon land follow, about 0..1. */
export function gorgeLine(x: number, z: number): number {
  const bend = noise(x / 90, z / 90, S + 31) * 0.55;
  return Math.abs(noise(x / 210 + bend, z / 210 - bend, S + 30)) + noise(x / 17, z / 17, S + 33) * 0.012;
}
/** 1 where the ground broke open down to the melt, 0 where it still holds and one can cross. */
const broken = (x: number, z: number): number => smoothstep(-0.34, -0.1, noise(x / 145, z / 145, S + 34));

/** 1 in the middle of a stream of lava, 0 beside it. Streams run at the bottom of the gorges. */
export function lavaAt(x: number, z: number): number {
  if (x > -1300 || z > -1300) return 0;
  const open = smoothstep(0.7, 0.95, broken(x, z));
  return realmLava(x, z, open > 0 ? smoothstep(0.062, 0.03, gorgeLine(x, z)) * open : 0);
}

/** Height of the black mountains over the floor of the demon land: knife-edged ridges, and sheer walls where the rock split off. */
export function cragAt(x: number, z: number): number {
  const [u, v] = [x + noise(x / 170, z / 170, S + 80) * 62, z + noise(x / 170, z / 170, S + 82) * 62];
  let [sum, size, far, side] = [0, 1, 330, 1];
  for (let i = 0; i < 5; i++) {
    // Finer ridges climb the flanks of the greater ones.
    const edge = 1 - Math.abs(noise(u / far, v / far, S + 100 + i)) * 1.55;
    const up = Math.max(0, edge) ** 2;
    sum += up * size * side;
    side = clamp(up * 1.5, 0, 1);
    size *= 0.47;
    far *= 0.49;
  }
  const h = smoothstep(0.24, 1.42, sum) ** 1.1 * 215;
  // Broken into ledges and walls of uneven height.
  const ledge = 30 + noise(x / 260, z / 260, S + 105) * 9;
  const at = h / ledge + noise(x / 75, z / 75, S + 106) * 0.55 + noise(x / 19, z / 19, S + 107) * 0.1;
  const wall = (Math.floor(at) + smoothstep(0.52, 0.86, at - Math.floor(at))) * ledge - (at * ledge - h);
  // Nothing levels the summits: they end in teeth.
  const teeth = Math.max(0, 1 - Math.abs(noise(u / 34, v / 34, S + 108)) * 2.4) ** 2 * 30 * smoothstep(60, 130, h);
  return Math.max(0, lerp(h, wall, 0.62 * smoothstep(14, 40, h) * smoothstep(190, 105, h)) + teeth);
}

/** Rifts so deep that no light reaches their floor. */
const RIFTS = [[[-2960, -2330], [-2820, -2250], [-2700, -2285], [-2560, -2205], [-2430, -2235]], [[-2900, -1610], [-2780, -1555], [-2650, -1590], [-2520, -1545]], [[-2290, -1900], [-2170, -1850], [-2050, -1885], [-1930, -1830]], [[-2150, -2330], [-2030, -2280], [-1900, -2320], [-1760, -2290], [-1640, -2330]]] as const;
/** 1 in the depth of a rift, 0 on its rim. */
export function riftAt(x: number, z: number): number {
  if (x > -1580 || z > -1480) return 0;
  let best = 0;
  for (const line of RIFTS) for (let i = 1; i < line.length; i++) {
    const [[ax, az], [bx, bz]] = [line[i - 1]!, line[i]!];
    const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2), 0, 1);
    const d = Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az));
    if (d > 60) continue;
    // Narrow at both ends.
    const along = (i - 1 + t) / (line.length - 1);
    const half = 15 * Math.sqrt(Math.max(0, 4 * along * (1 - along))) + noise(x / 31, z / 31, S + 35) * 7 + noise(x / 9, z / 9, S + 36) * 1.6;
    best = Math.max(best, smoothstep(half + 3.5, half - 3.5, d));
  }
  return best;
}

/** Ground that dried and burst into plates: each lies tilted at its own height, with clefts between. */
function plates(x: number, z: number): number {
  const size = 27;
  const [px, pz] = [x / size + noise(x / 20, z / 20, S + 37) * 0.16, z / size + noise(x / 20, z / 20, S + 38) * 0.16];
  const [cx, cz] = [Math.floor(px), Math.floor(pz)];
  let [d1, d2, h, tx, tz] = [9, 9, 0, 0, 0];
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const [gx, gz] = [cx + i, cz + j];
    const [dx, dz] = [gx + 0.15 + hash2(gx, gz, S + 39) * 0.7 - px, gz + 0.15 + hash2(gx, gz, S + 41) * 0.7 - pz];
    const d = Math.hypot(dx, dz);
    if (d < d1) {
      d2 = d1;
      d1 = d;
      const turn = hash2(gx, gz, S + 42) * 6.283;
      [h, tx, tz] = [hash2(gx, gz, S + 43), Math.cos(turn) * dx, Math.sin(turn) * dz];
    } else if (d < d2) d2 = d;
  }
  return h * 1.7 + (tx + tz) * 3.2 - smoothstep(0.17, 0.05, d2 - d1) * 3.4;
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

/** The sea floor: shallow shelves, deeps off them as on the Earth, hills and hollows everywhere, and the reef. */
export function seaBed(x: number, z: number, inland: number): number {
  const deep = Math.max(0, -elevationAt(x, z).y) * DEPTH * smoothstep(-15, -110, inland);
  const swell = (fbm(x / 170, z / 170, 3, S + 51) * 11 + noise(x / 34, z / 34, S + 52) * 1.3) * smoothstep(2, 16, deep);
  const bed = WATER_Y - 3.5 - deep + Math.min(swell, deep * 0.6) + noise(x / 90, z / 90, S + 50) * 0.7;
  const reef = reefAt(x, z);
  return reef > 0 ? lerp(bed, reefBed(x, z), reef) : bed;
}

/** Ground of each climate on top of `lift`, blended over `h`, the ground of temperate country. */
export function farHeight(x: number, z: number, h: number, c: Readonly<Climate>, inland: number, lift: number): number {
  const rest = 1 - c.desert - c.steppe - c.savanna - c.jungle - c.taiga - c.alpine - c.demon - c.ice;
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
  if (c.ice > 0) sum += c.ice * iceSheet(x, z, inland);
  if (c.demon > 0) {
    // Black mountains over floors of burst ground, cut by gorges and rifts.
    const line = gorgeLine(x, z);
    const crag = cragAt(x, z) * smoothstep(0.1, 0.3, line);
    let g = 31 + noise(x / 60, z / 60, S + 80) * 1.6 + crag;
    g += plates(x, z) * smoothstep(0, 0.3, noise(x / 120, z / 120, S + 44) + 0.15) * smoothstep(30, 6, crag);
    // Steps in the walls show the layers the land was laid down in.
    const fall = 1 - smoothstep(0.07, 0.135, line);
    const steps = fall * 3;
    const wall = (Math.floor(steps) + smoothstep(0.25, 0.75, steps - Math.floor(steps))) / 3;
    g = lerp(g, 2.5 + noise(x / 12, z / 12, S + 45) * 0.5, lerp(fall, wall, 0.7) * broken(x, z));
    sum += smoothstep(0, 1, c.demon) * (lerp(g, -1, riftAt(x, z)) - lavaAt(x, z) * 1.3 * smoothstep(0.5, 0.9, c.demon)) + (c.demon - smoothstep(0, 1, c.demon)) * 6;
  }
  if (c.desert + c.savanna > 0) {
    const d = oasisDistance(x, z);
    if (d < 110) sum = lerp(Math.min(sum, lerp(-6.5, WATER_Y + 1.5, smoothstep(-13, 4, d))), sum, smoothstep(6, 110, d));
  }
  return carve(x, z, sum);
}

/** An ice sheet: peaks that pierce it, walls where it broke and slid, and crevasses across its flow. */
function iceSheet(x: number, z: number, inland: number): number {
  const peaks = ridged(x / 300 + noise(x / 140, z / 140, S + 46) * 0.3, z / 300, 4, S + 47) ** 1.7 * 120 * smoothstep(60, 260, inland);
  let h = 17 + noise(x / 70, z / 70, S + 84) * 2 + smoothstep(80, 330, inland) * 16 + peaks;
  const flat = smoothstep(42, 14, peaks);
  // Walls of clear ice, as sheer as the sheet is thick.
  const ragged = noise(x / 14, z / 14, S + 48) * 0.045;
  h += (smoothstep(-0.03, 0.03, noise(x / 230, z / 230, S + 49) + ragged) * 15 + smoothstep(-0.035, 0.035, noise(x / 160, z / 160, S + 53) + ragged - 0.22) * 10) * flat;
  const [u, v] = [x * 0.8 + z * 0.6, z * 0.8 - x * 0.6];
  const cleft = smoothstep(0.1, 0.035, Math.abs(noise(u / 42, v / 190, S + 54))) * smoothstep(0.05, 0.3, noise(x / 130, z / 130, S + 56));
  return h - cleft * 12 * flat;
}

/** Lets a land fall off into the sea. Ice ends in cliffs. */
export function coast(x: number, z: number, h: number, inland: number, ice: number): number {
  if (inland > 24) return h;
  const sea = seaBed(x, z, inland);
  const jag = ice > 0 ? ice * (noise(x / 23, z / 23, S + 57) * 7 + noise(x / 8, z / 8, S + 58) * 2.5) : 0;
  const [from, to] = [lerp(-13, -12, ice) + jag, lerp(24, -3, ice) + jag];
  return inland > from ? lerp(sea, h, smoothstep(from, to, inland)) : sea;
}
