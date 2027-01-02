import { realmLava } from './realms';
import { WATER_Y, WORLD_SEED } from './constants';
import { EARTH, EARTH_CLIMATE, EARTH_HEIGHTS, EARTH_ROWS } from './earth';
import { clamp, lerp, smoothstep } from './math';
import { wildness } from './terrain';
import { fbm, hash2, noise, ridged } from './noise';
import { POOLS, courses, moistureAt, reliefAt, type Flow } from './relief';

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

/** Water holes of the deserts and the grassland. */
export const OASES = [[57, 32, 20], [61.2, 31, 15], [77, 19, 22], [79.5, 15.5, 15], [94.7, 40.1, 15], [103, 41.8, 12]] as const;
const SPRINGS = OASES
  .map(([lon, lat, r]) => [...geo(lon, lat), r] as const);

/** Streams in short pieces, looked up by squares of the world so that nobody measures them all. */
interface Reach { line: readonly Flow[]; x: number; z: number; r: number }
function reaches(all: readonly (readonly Flow[])[]): Reach[] {
  const out: Reach[] = [];
  for (const line of all) for (let i = 0; i < line.length - 1; i += 4) {
    const part = line.slice(i, i + 5);
    const [x, z] = part[part.length >> 1]!;
    out.push({ line: part, x, z, r: Math.max(...part.map((p) => Math.hypot(p[0] - x, p[1] - z) + p[3])) });
  }
  return out;
}
const found = { edge: Infinity, level: 0, half: 0 };
function nearest(all: () => readonly (readonly Flow[])[]): (x: number, z: number, reach: number) => Readonly<typeof found> {
  const SIDE = 64;
  const squares = new Map<number, readonly Reach[]>();
  let list: readonly Reach[] | undefined;
  return (x, z, reach) => {
    const [i, j] = [Math.floor(x / SIDE), Math.floor(z / SIDE)];
    const key = i * 65536 + j;
    let near = squares.get(key);
    if (!near) {
      const [mx, mz] = [(i + 0.5) * SIDE, (j + 0.5) * SIDE];
      squares.set(key, (near = (list ??= reaches(all())).filter((r) => Math.hypot(r.x - mx, r.z - mz) < r.r + SIDE * 0.71 + 110)));
    }
    found.edge = Infinity;
    for (const { line, x: cx, z: cz, r } of near) {
      if (Math.hypot(x - cx, z - cz) - r > Math.min(found.edge, reach)) continue;
      for (let k = 0; k < line.length - 1; k++) {
        const [a, b] = [line[k]!, line[k + 1]!];
        const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const half = a[3] + (b[3] - a[3]) * t;
        const d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) - half;
        if (d < found.edge) [found.edge, found.level, found.half] = [d, a[2] + (b[2] - a[2]) * t, half];
      }
    }
    return found;
  };
}
const [waters, lavas] = [nearest(() => courses().water), nearest(() => courses().lava)];

/** Banks are never as straight as a chart draws them: where a point of the chart comes to lie. */
export const waterBend = (x: number, z: number): [x: number, z: number] => [x - noise(x / 23, z / 23, S + 41) * 2.2, z - noise(x / 23, z / 23, S + 42) * 2.2];
/** The water nearest to a place: metres to its edge (negative in it), the level of its surface and half its width. Reused by the next call. */
export function waterNear(x: number, z: number, reach = 120): Readonly<typeof found> {
  const w = waters(x + noise(x / 23, z / 23, S + 41) * 2.2, z + noise(x / 23, z / 23, S + 42) * 2.2, reach);
  for (const [px, pz, r, y, kind] of POOLS) {
    if (kind !== 0 || Math.abs(x - px) > r + reach || Math.abs(z - pz) > r + reach) continue;
    const d = poolEdge(x, z, px, pz, r);
    if (d < w.edge) [found.edge, found.level, found.half] = [d, y, r];
  }
  return w;
}
const poolEdge = (x: number, z: number, px: number, pz: number, r: number): number => Math.hypot(x - px, z - pz) - r * (1 + noise(x / 26, z / 26, S + 43) * 0.3) + noise(x / 7, z / 7, S + 44) * 0.8;
/** The level of a brook or mountain lake at a place, or -Infinity where there is none. */
export function brookAt(x: number, z: number): number {
  const w = waterNear(x, z, 4);
  return w.edge < 0.6 && w.level > WATER_Y + 0.35 ? w.level : -Infinity;
}
/** Metres to the edge of the nearest river, brook or lake; negative in the water. */
export const streamAt = (x: number, z: number): number => waterNear(x, z).edge;
/** Digs their beds into the floors of the valleys. */
export function carve(x: number, z: number, h: number): number {
  const { edge, level, half } = waterNear(x, z, 24);
  if (edge > 16) return h;
  if (level < WATER_Y + 0.35) {
    // Rivers at the level of the sea are deep enough to swim in, towards the middle.
    const bank = lerp(WATER_Y + 1, h, smoothstep(2, 16, edge));
    return edge > 3 ? Math.max(bank, WATER_Y + 0.7) : Math.min(bank, lerp(WATER_Y - Math.min(3.4, 0.9 + half * 0.45), bank, smoothstep(-Math.min(6, half), 3, edge)));
  }
  // Brooks run knee-deep between low banks.
  const bank = lerp(level + 0.4, h, smoothstep(0.8, 9 + half, edge));
  return lerp(level - Math.min(0.85, 0.3 + half * 0.16), bank, smoothstep(-Math.min(1.6, half), 0.9, edge));
}
/** 1 on the ice of a frozen mountain lake, 0 on its shore. */
export function frozenAt(x: number, z: number): number {
  for (const [px, pz, r, , kind] of POOLS) if (kind === 1 && Math.abs(x - px) < r * 1.5 && Math.abs(z - pz) < r * 1.5) return smoothstep(1, -2, poolEdge(x, z, px, pz, r));
  return 0;
}

/** Metres to the edge of the nearest stream or lake of lava, for those not blocked by crust that one can cross. */
function lavaEdge(x: number, z: number): number {
  let d = lavas(x + noise(x / 17, z / 17, S + 33) * 3.5, z + noise(x / 17, z / 17, S + 34) * 3.5, 90).edge;
  for (const [px, pz, r, , kind] of POOLS) if (kind === 2 && Math.abs(x - px) < r + 90) d = Math.min(d, poolEdge(x, z, px, pz, r));
  return d;
}
/** How far a place lies from the lava, 0 at its edge to 1. */
export const gorgeLine = (x: number, z: number): number => clamp(lavaEdge(x, z) / 62, 0, 1);
/** Here and there the crust has closed, and one can cross. */
const broken = (x: number, z: number): number => smoothstep(-0.42, -0.3, noise(x / 75, z / 75, S + 34));

/** 1 in the middle of a stream of lava, 0 beside it. Streams run down the valleys from the craters. `blur` widens the edge, for coarse pictures of it. */
export function lavaAt(x: number, z: number, blur = 0): number {
  if (x > -1300 || z > -1300) return 0;
  const d = lavaEdge(x, z);
  return realmLava(x, z, d < 1 + blur ? smoothstep(0.8 + blur, -1.2 - blur * 0.5, d) * broken(x, z) * smoothstep(0.6, 0.85, climateAt(x, z).demon) : 0);
}

/** Height of the black mountains over the plains of the demon land. */
export const cragAt = (x: number, z: number): number => Math.max(0, reliefAt(x, z).y - 36);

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
  return Math.min(streamAt(x, z), springAt(x, z));
}
function springAt(x: number, z: number): number {
  let d = Infinity;
  for (const [cx, cz, r] of SPRINGS) if (Math.abs(x - cx) < 250 && Math.abs(z - cz) < 250) d = Math.min(d, Math.hypot(x - cx, z - cz) - r + noise(x / 17, z / 17, S + 40) * 5);
  return d;
}

/** Game metres for a metre of depth at sea. */
const DEPTH = 0.018;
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

/** How far high country reaches above its feet: 0 in the lowlands and where the ground of the first lands rules. */
export const rangeAt = (x: number, z: number): number => Math.max(0, reliefAt(x, z).y * wildness(x, z) - 40);
/** How much of the ground lies under lasting snow, `n` wanders around 0. */
export const snowAt = (x: number, y: number, z: number, n = 0): number => (y > 50 ? smoothstep(-16, 14, y + n * 16 - snowLine(z)) * smoothstep(12, 40, rangeAt(x, z)) : 0);
/** Height of the lasting snow: high in the south, low in the north. */
export const snowLine = (z: number): number => lerp(60, 118, smoothstep(-1700, 100, z));

/** The sea floor: shallow shelves, deeps off them as on the Earth, hills and hollows everywhere, and the reef. */
export function seaBed(x: number, z: number, inland: number): number {
  const deep = Math.max(0, -elevationAt(x, z).y) * DEPTH * smoothstep(-15, -110, inland);
  const swell = (fbm(x / 170, z / 170, 3, S + 51) * 11 + noise(x / 34, z / 34, S + 52) * 1.3) * smoothstep(2, 16, deep);
  const bed = WATER_Y - 3.5 - deep + Math.min(swell, deep * 0.6) + noise(x / 90, z / 90, S + 50) * 0.7;
  const reef = reefAt(x, z);
  return reef > 0 ? lerp(bed, reefBed(x, z), reef) : bed;
}

/** The worn land of relief.ts with what is too small for it: dunes, clods, burst plates and crevasses. */
export function farHeight(x: number, z: number, c: Readonly<Climate>): number {
  const { y, slope } = reliefAt(x, z);
  // Turned and bent, so that the lattice of the noise never shows in the rock.
  const [rx, rz] = [x * 0.79 + z * 0.61 + noise(x / 31, z / 31, S + 70) * 11, z * 0.79 - x * 0.61 + noise(x / 29, z / 29, S + 69) * 11];
  const rough = smoothstep(0.25, 0.9, slope);
  // Ribs of hard rock on the steep, soft swells on the level.
  let h = y + rough * (ridged(rx / 34, rz / 34, 3, S + 71) * 8 - 3.2) + (1 - rough) * noise(x / 38, z / 38, S + 73) * 0.7;
  const flat = smoothstep(0.3, 0.1, slope);
  const firm = smoothstep(8, 46, waterNear(x, z, 60).edge);
  if (c.desert > 0.05 && flat > 0) {
    // The wind piles sand on the plains: long crests across it, gentle before and steep behind.
    const sea = smoothstep(-0.1, 0.35, noise(x / 420, z / 420, S + 74));
    const run = (x * 0.9 + z * 0.43) / 74 + noise(x / 150, z / 150, S + 55) * 0.9 + noise(x / 52, z / 52, S + 56) * 0.18;
    const t = run - Math.floor(run);
    const dune = t < 0.72 ? smoothstep(0, 0.72, t) : smoothstep(1, 0.72, t);
    h += smoothstep(0.1, 0.6, c.desert) * flat * firm * sea * dune * (4.5 + 4 * noise(x / 110, z / 110, S + 57));
  }
  if (c.ice > 0) {
    const { ice } = moistureAt(x, z);
    if (ice > 0.3) {
      const [u, v] = [x * 0.8 + z * 0.6, z * 0.8 - x * 0.6];
      h -= c.ice * smoothstep(0.1, 0.03, Math.abs(noise(u / 36, v / 130, S + 54))) * smoothstep(0.05, 0.3, noise(x / 95, z / 95, S + 58)) * smoothstep(0.45, 0.8, ice) * 9;
    }
    const lake = frozenAt(x, z);
    if (lake > 0) h = lerp(h, y - 0.6, lake);
  }
  if (c.demon > 0) {
    const d = lavaEdge(x, z);
    const calm = smoothstep(3, 18, d);
    // Basalt breaks into ledges: short walls with treads between them.
    const step = 13 + noise(rx / 180, rz / 180, S + 105) * 4;
    const at = h / step + noise(rx / 70, rz / 70, S + 106) * 1.3 + noise(rx / 24, rz / 24, S + 107) * 0.35;
    const ledge = (Math.floor(at) + smoothstep(0.5, 0.86, at - Math.floor(at)) - at) * step;
    let m = h + ledge * 0.5 * smoothstep(0.45, 0.95, slope) * smoothstep(-0.2, 0.3, noise(rx / 95, rz / 95, S + 109)) + Math.max(0, 1 - Math.abs(noise(rx / 38, rz / 38, S + 108)) * 2.6) ** 2 * 15 * smoothstep(95, 150, y);
    m += plates(x, z) * flat * smoothstep(0, 0.3, noise(x / 120, z / 120, S + 44) + 0.15) * smoothstep(44, 36, y);
    m = lerp(y - 1.6, m, calm) - lavaAt(x, z, 2) * 0.5;
    h = lerp(lerp(h, m, smoothstep(0.2, 0.9, c.demon)), -1, riftAt(x, z) * smoothstep(0.5, 0.9, c.demon));
  }
  if (c.desert + c.savanna > 0) {
    const d = springAt(x, z);
    if (d < 70) h = lerp(Math.min(h, lerp(-6.5, WATER_Y + 1.5, smoothstep(-13, 4, d))), h, smoothstep(6, 70, d));
  }
  return h;
}

/** Lets a land fall off into the sea. Ice ends in cliffs. */
export function coast(x: number, z: number, h: number, inland: number, ice: number): number {
  if (inland > 24) return h;
  const sea = seaBed(x, z, inland);
  const jag = ice > 0 ? ice * (noise(x / 23, z / 23, S + 57) * 7 + noise(x / 8, z / 8, S + 58) * 2.5) : 0;
  const [from, to] = [lerp(-13, -12, ice) + jag, lerp(24, -3, ice) + jag];
  return inland > from ? lerp(sea, h, smoothstep(from, to, inland)) : sea;
}
