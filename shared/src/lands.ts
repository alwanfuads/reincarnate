import { WATER_Y, WORLD, WORLD_SEED } from './constants';
import { EARTH, EARTH_ROWS } from './earth';
import { clamp, lerp, smoothstep } from './math';
import { fbm, noise, ridged } from './noise';

/**
 * The world is Asia in miniature: its real coastline, seas, ranges and great rivers, and climates near where
 * they belong. Players arrive in its heart, whose land is shaped in terrain.ts; Kamchatka, the land of
 * volcanoes, belongs to demons. North is -Z. One degree of longitude is DEGREE metres, in the Miller projection.
 */
const DEGREE = 40;
/** Where the origin lies: longitude, and latitude in units of the projection. */
const [LON, LAT] = [86, 52.6];
type Point = readonly [x: number, z: number];

const miller = (lat: number): number => (1.25 * Math.log(Math.tan(Math.PI / 4 + (0.4 * lat * Math.PI) / 180)) * 180) / Math.PI;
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

/** Straits too narrow for the chart: they are opened by hand. */
const STRAITS = ([[56.6, 26.6, 20], [103.2, 1.1, 12]] as const).map(([lon, lat, r]) => [...geo(lon, lat), r] as const);

const shore = { inland: 0 };
/** Metres from the coast: positive on land, negative at sea. The result is reused by the next call. */
export function shoreAt(x: number, z: number): Readonly<typeof shore> {
  // The heart of Asia, where no coast is near.
  if (x * x + z * z < 640 * 640) {
    shore.inland = 400;
    return shore;
  }
  const d = chart ?? measure();
  const wx = x + noise(x / 97, z / 97, S) * 8 + noise(x / 31, z / 31, S + 1) * 5;
  const wz = z + noise(x / 97, z / 97, S + 2) * 8 + noise(x / 31, z / 31, S + 3) * 5;
  const gx = clamp((wx - WEST) / STEP - 0.5, 0, EARTH.cols - 1.001);
  const gz = clamp((wz - NORTH) / STEP - 0.5, 0, EARTH.rows - 1.001);
  const at = Math.floor(gz) * EARTH.cols + Math.floor(gx);
  const [u, v] = [gx % 1, gz % 1];
  let inland = (d[at]! * (1 - u) + d[at + 1]! * u) * (1 - v) + (d[at + EARTH.cols]! * (1 - u) + d[at + EARTH.cols + 1]! * u) * v;
  for (const [sx, sz, r] of STRAITS) if (Math.abs(x - sx) < 90 && Math.abs(z - sz) < 90) inland = Math.min(inland, Math.hypot(x - sx, z - sz) - r);
  // Beyond the edge of the chart there is only sea.
  shore.inland = Math.min(inland, x - WORLD.west - 30, WORLD.east - 30 - x, z - WORLD.north - 30, WORLD.south - 30 - z);
  return shore;
}

/** Climates far from where players arrive. */
export interface Climate { snow: number; tundra: number; desert: number; savanna: number; demon: number; jungle: number }
type Zone = keyof Climate;
/** Soft ellipses in degrees: climate, longitude, latitude, half width, half height. Later ones lie over earlier ones. */
const ZONES = ([
  ['desert', 45, 23, 17, 13], ['desert', 58, 31, 9, 6], ['desert', 70, 27, 5, 4.5], ['desert', 56, 42, 5.2, 4.5],
  ['savanna', 77.5, 17.5, 8, 7.5], ['jungle', 81, 8, 3, 4], ['jungle', 104, 10, 12, 11], ['jungle', 122, 2, 33, 15],
  ['demon', 163, 58, 13, 10.5],
] as const).map(([zone, lon, lat, rx, rz]) => {
  const [x, z] = geo(lon, lat);
  const top = geo(lon, Math.min(82, lat + rz))[1];
  return { zone, x, z, rx: rx * DEGREE, rz: z - top };
});
/** Latitude where the trees end, along the longitudes, and where the ice begins. */
const TREES: readonly Point[] = ([[55, 66], [80, 68.5], [100, 69.5], [125, 69], [145, 67], [165, 65.5], [192, 62]] as const).map(([lon, lat]) => geo(lon, lat));
const ICE: readonly Point[] = ([[24, 75], [75, 73], [105, 72.6], [140, 73.5], [192, 73.5]] as const).map(([lon, lat]) => geo(lon, lat));
function limit(line: readonly Point[], x: number): number {
  let i = 1;
  while (i < line.length - 1 && line[i]![0] < x) i++;
  const [a, b] = [line[i - 1]!, line[i]!];
  return lerp(a[1], b[1], smoothstep(a[0], b[0], x));
}

const KINDS: readonly Zone[] = ['snow', 'tundra', 'desert', 'savanna', 'demon', 'jungle'];
const climate: Climate = { snow: 0, tundra: 0, desert: 0, savanna: 0, demon: 0, jungle: 0 };
/** The climate of a place; the weights sum to at most one. The result is reused by the next call. */
export function climateAt(x: number, z: number): Readonly<Climate> {
  for (const k of KINDS) climate[k] = 0;
  if (x * x + z * z < 1000 * 1000) return climate;
  const n = noise(x / 420, z / 420, S + 22) * 0.2 + noise(x / 170, z / 170, S + 20) * 0.13 + noise(x / 47, z / 47, S + 21) * 0.045;
  const cover = (zone: Zone, w: number) => {
    if (w <= 0) return;
    for (const k of KINDS) climate[k] *= 1 - w;
    climate[zone] += w;
  };
  const warm = n * 400;
  if (z < 200) {
    const trees = limit(TREES, x);
    cover('tundra', smoothstep(trees + 30, trees - 30, z + warm));
  }
  for (const c of ZONES) {
    const [dx, dz] = [(x - c.x) / c.rx, (z - c.z) / c.rz];
    if (Math.abs(dx) < 1.3 && Math.abs(dz) < 1.3) cover(c.zone, smoothstep(1.07, 0.93, Math.hypot(dx, dz) + n));
  }
  if (z < 0) {
    const ice = limit(ICE, x);
    cover('snow', smoothstep(ice + 25, ice - 25, z + warm));
  }
  return climate;
}

/** The great ranges: height, half width in metres, then the crest in degrees. */
const RANGES = ([
  [210, 95, [67, 36], [69, 31.5], [73, 27.5], [79, 25.2], [84, 24.6], [88, 25.3]], [150, 100, [96, 28.5], [99, 26], [101, 23]], [95, 90, [45, 37], [50, 33], [55, 29]], [140, 75, [39.5, 43.3], [44, 42.5], [48, 41]], [70, 70, [30, 37.2], [36, 38], [42, 39]],
  [80, 70, [59.5, 53], [61, 59], [63, 64], [67.5, 67.5]], [90, 65, [42.8, 19], [44, 15]], [55, 60, [74.5, 20], [75.8, 14], [77, 9.5]],
  [95, 42, [137, 35.7], [139.5, 37.5], [141, 40]], [60, 36, [128.2, 41], [128.8, 37.5]], [90, 90, [127, 64], [134, 67], [143, 66], [150, 62]],
  [85, 34, [97, 4], [100.5, -0.8], [104, -4.7]], [75, 22, [107, -7], [110.3, -7.3], [113.5, -7.8]], [140, 52, [136, -3.8], [140.5, -4.8], [146, -6.7]], [70, 45, [115.5, 2], [117, 5]], [60, 32, [120.3, -2.8], [121, 1]],
] as const).map(([tall, wide, ...crest]) => ({ tall, wide, line: crest.map(([lon, lat]) => geo(lon, lat)) }));
/** Great rivers from mouth to source, and lakes, as drawn in any atlas. */
const RIVERS: readonly { half: number; line: readonly Point[] }[] = ([
  [7, [72, 73.5], [72.5, 69], [67, 66], [69.5, 61], [76, 60], [82, 56]], [7, [126, 74], [125, 70], [124, 66.5]], [5, [67, 23.5], [69, 27.5], [71.5, 31.5]],
  [7, [122.5, 31.5], [117, 30.8], [112, 30], [108, 30.5]], [6, [119.5, 38], [114, 35]], [5, [106.8, 9.5], [105, 12.5], [105, 17], [101.5, 20]],
  [5, [48.4, 29.8], [45.5, 32.5], [42, 35.5], [39, 37]], [7, [141.5, 52.7], [136, 49.3], [130, 48.5]], [4, [109.2, 0], [112, 0.4], [114, 0.8]],
] as const).map(([half, ...course]) => ({ half, line: course.map(([lon, lat]) => geo(lon, lat)) }));
/** The arms of the river valley run on to the Arctic Ocean, as the Yenisei does, and east to the sea of Okhotsk. */
const ARMS: typeof RIVERS = [
  { half: 15, line: [[437, -1390], [300, -1560], [-60, -1700], [-180, -1900]] },
  { half: 9, line: [[1090, -965], [1400, -900], [1700, -640], [1960, -500], [2280, -380]] },
];
const LAKES = ([[60, 45, 1.2, 1.1], [43, 38.6, 0.6, 0.35], [98.9, 2.6, 0.45, 0.4], [121.3, -2.6, 0.4, 0.3]] as const).map(([lon, lat, rx, rz]) => ({ at: geo(lon, lat), rx: rx * DEGREE, rz: geo(lon, lat - rz)[1] - geo(lon, lat)[1] }));
/** Water holes of the deserts and the grassland. */
const OASES = ([[47, 24, 22], [42, 29, 17], [57, 32, 20], [52, 19.5, 17], [77, 19, 22], [79.5, 15.5, 15]] as const)
  .map(([lon, lat, r]) => [...geo(lon, lat), r] as const);
export const VOLCANO = (([x, z]) => ({ x, z, radius: 250, height: 150 }))(geo(159.3, 56));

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
function nearby<T extends { line: readonly Point[] }>(all: readonly T[], reach: (t: T) => number): (x: number, z: number) => readonly T[] {
  const SIDE = 256;
  const squares = new Map<number, T[]>();
  return (x, z) => {
    const [i, j] = [Math.floor(x / SIDE), Math.floor(z / SIDE)];
    const key = i * 8192 + j;
    let list = squares.get(key);
    if (!list) squares.set(key, (list = all.filter((t) => along(t.line, (i + 0.5) * SIDE, (j + 0.5) * SIDE) < SIDE * 0.71 + reach(t))));
    return list;
  };
}
const rangesNear = nearby(RANGES, (r) => r.wide + 30);
const BANK = 70;
const riversNear = nearby([...RIVERS, ...ARMS], () => BANK + 50);

/** Height a great range adds, without what rain has cut into it. */
export function rangeAt(x: number, z: number): number {
  let h = 0;
  for (const r of rangesNear(x, z)) {
    const d = along(r.line, x, z) + noise(x / 60, z / 60, S + 75) * 24;
    if (d < r.wide) h = Math.max(h, r.tall * smoothstep(r.wide, 0, d));
  }
  return h;
}
const rugged = (x: number, z: number): number => 0.3 + ridged((x + z * 0.55) / 210 + noise(x / 130, z / 130, S + 76) * 0.3, (z - x * 0.55) / 210, 4, S + 71) * 1.15;

/** Metres to the edge of the nearest river or lake; negative in the water. */
export function streamAt(x: number, z: number): number {
  let best = Infinity;
  for (const r of riversNear(x, z)) best = Math.min(best, along(r.line, x + noise(x / 62, z / 62, S + 41) * 15, z + noise(x / 62, z / 62, S + 42) * 15) - r.half);
  for (const { at, rx, rz } of LAKES) {
    const [dx, dz] = [(x - at[0]) / rx, (z - at[1]) / rz];
    if (Math.abs(dx) < 4 && Math.abs(dz) < 4) best = Math.min(best, (Math.hypot(dx, dz) * (1 + noise(x / 27, z / 27, S + 43) * 0.14) - 1) * Math.min(rx, rz));
  }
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

/** 1 in the middle of a stream of lava, 0 beside it. */
export function lavaAt(x: number, z: number): number {
  const bend = noise(x / 90, z / 90, S + 31) * 0.55;
  const v = Math.abs(noise(x / 210 + bend, z / 210 - bend, S + 30));
  return Math.max(smoothstep(0.05, 0.022, v), smoothstep(31, 23, Math.hypot(x - VOLCANO.x, z - VOLCANO.z)));
}

export const seaBed = (x: number, z: number): number => -21 + noise(x / 120, z / 120, S + 50) * 5;

/** Ground of each climate, blended over `h`, the ground of temperate country. */
export function farHeight(x: number, z: number, h: number, c: Readonly<Climate>, inland: number): number {
  const rest = 1 - c.snow - c.tundra - c.desert - c.savanna - c.demon - c.jungle;
  // Hollows stay dry here; the lakes have places of their own.
  let sum = (h < 0.5 ? 0.5 + (h - 0.5) * 0.2 : h) * rest;
  if (c.desert > 0) {
    const crest = 1 - Math.abs(noise(x / 85 + noise(x / 60, z / 60, WORLD_SEED + 20) * 0.5, z / 190 + noise(x / 130, z / 130, S + 55) * 0.55, WORLD_SEED + 21));
    sum += c.desert * (8 + fbm(x / 320, z / 320, 2, WORLD_SEED + 22) * 14 + crest * crest * 11);
  }
  if (c.savanna > 0) {
    // Flat-topped hills here and there.
    const hill = noise(x / 150, z / 150, S + 62) + noise(x / 31, z / 31, S + 63) * 0.16;
    sum += c.savanna * (6 + fbm(x / 390, z / 390, 3, S + 60) * 12 + noise(x / 52, z / 52, S + 61) * 0.7 + smoothstep(0.55, 0.68, hill) * (16 + noise(x / 70, z / 70, S + 64) * 4) * smoothstep(60, 150, inland));
  }
  if (c.tundra > 0) sum += c.tundra * (2.8 + fbm(x / 165, z / 165, 3, S + 70) * 11);
  if (c.snow > 0) sum += c.snow * (8 + noise(x / 70, z / 70, S + 72) * 2 + smoothstep(80, 330, inland) * 26);
  if (c.jungle > 0) sum += c.jungle * (4 + noise(x / 26, z / 26, S + 90) + smoothstep(25, 120, inland) * (6 + fbm(x / 120, z / 120, 3, S + 92) * 22));
  if (c.demon > 0) {
    const d = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
    let g = 6 + noise(x / 60, z / 60, S + 80) * 1.6 + smoothstep(80, 260, inland) * ridged(x / 250, z / 250, 4, S + 81) ** 1.8 * 110 * smoothstep(0.03, 0.2, Math.abs(noise(x / 210, z / 210, S + 30))) * smoothstep(180, 300, d);
    if (d < VOLCANO.radius) {
      const t = 1 - d / VOLCANO.radius;
      const cone = VOLCANO.height * t ** 1.7 * (1 + noise(x / 45, z / 45, S + 82) * 0.1);
      g += Math.min(cone, lerp(88, cone, smoothstep(22, 48, d)));
    }
    sum += c.demon * (g - lavaAt(x, z) * 1.3);
  }
  const range = rangeAt(x, z);
  if (range > 0) sum += range * rugged(x, z) * smoothstep(-10, 45, inland);
  if (c.desert + c.savanna > 0) {
    const d = oasisDistance(x, z);
    if (d < 70) sum = lerp(Math.min(sum, lerp(-6.5, WATER_Y + 1.5, smoothstep(-13, 4, d))), sum, smoothstep(6, 70, d));
  }
  return carve(x, z, sum);
}

/** Lets a land fall off into the sea. Ice ends in cliffs, and slabs that broke off drift before them. */
export function coast(x: number, z: number, h: number, inland: number, snow: number): number {
  if (inland > 24) return h;
  const sea = seaBed(x, z);
  const [from, to] = [lerp(-36, -11, snow), lerp(24, 5, snow)];
  const ground = inland > from ? lerp(sea, h, smoothstep(from, to, inland)) : sea;
  if (snow < 0.3 || inland > -14 || inland < -80) return ground;
  const slab = smoothstep(0.26, 0.34, noise((x + z * 0.6) / 31, (z - x * 0.6) / 31, S + 73) * 0.75 + noise(x / 13, z / 13, S + 74) * 0.4) * smoothstep(0.3, 0.7, snow) * smoothstep(-80, -55, inland) * smoothstep(-14, -19, inland);
  return lerp(ground, WATER_Y + 1, slab);
}
