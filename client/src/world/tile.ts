import { clamp,
  CHUNK, CRAGS, Kind, PROP_STRIDE, WATER_Y, WORLD_SEED, SAKURA, biomeAt, chunkProps, cragTop, creekDistance, gardenCreek, hollowAt, riverBank, heightAt, frostAt, lavaAt, riftAt, reefAt, oasisDistance, snowAt, shoreAt, noise, moistureAt, frozenAt, waterNear, outletDistance, PAVILION, pathDistance, pondShore, sakuraWeight, shoreDistance, soilAt, valleyWeight, walkDistance, smoothstep, newBiome,
} from '@reincarnate/shared';

/** Quads per tile side; identical for every tile size, so all tiles share one index. */
export const SEG = 32;
export const TILE_VERTS = (SEG + 1) ** 2 + SEG * 4;

export interface TileData {
  position: Float32Array;
  normal: Int8Array;
  /** RGB: linear albedo. A: how well grass grows here. */
  color: Uint8Array;
  /** Height of the parent tile's surface at this vertex, and the tile size. */
  morph: Float32Array;
  minY: number;
  maxY: number;
}

type RGB = readonly [number, number, number];
const GRASS: RGB = [0.1, 0.138, 0.024];
const LUSH: RGB = [0.06, 0.115, 0.02];
const DRY: RGB = [0.185, 0.16, 0.04];
const FOREST: RGB = [0.095, 0.115, 0.045];
const ROCK: RGB = [0.25, 0.245, 0.225];
/** Bare rock of dry country. */
const CRAG: RGB = [0.3, 0.255, 0.2];
const SNOW: RGB = [0.68, 0.735, 0.81];
const SAND: RGB = [0.62, 0.44, 0.24];
/** Grass bleached by the sun, the dry grass of the steppe, the thin turf of Tibet, and the needles and moss under conifers. */
const STRAW: RGB = [0.27, 0.222, 0.068];
const MOOR: RGB = [0.2, 0.166, 0.082];
const STEPPE: RGB = [0.19, 0.175, 0.062];
const NEEDLES: RGB = [0.098, 0.108, 0.045];
/** The demon land: red earth around it, ash, black rock and what glows between. The ground shader makes LAVA shine. */
const BARREN: RGB = [0.33, 0.235, 0.15];
const RED: RGB = [0.37, 0.165, 0.09];
const ASH: RGB = [0.05, 0.044, 0.045];
const BASALT: RGB = [0.036, 0.033, 0.036];
/** Where light does not reach. */
const SEABED: RGB = [0.6, 0.55, 0.42];
const GLOOM: RGB = [0.004, 0.003, 0.005];
const GLACIER: RGB = [0.3, 0.55, 0.68];
const LAVA: RGB = [0.92, 0.13, 0.015];
const BEACH: RGB = [0.66, 0.56, 0.4];
const SHORE: RGB = [0.3, 0.275, 0.215];
/** River gravel, warm with fine sediment. */
const SILT: RGB = [0.3, 0.245, 0.165];
const MOSS: RGB = [0.068, 0.125, 0.022];
/** Trodden earth: pale because it is packed and dry. */
/** Silt and rotted leaves, and the dark turf rooted in it. */
const MUD: RGB = [0.215, 0.155, 0.09];
const SEDGE: RGB = [0.135, 0.155, 0.036];
const PATH: RGB = [0.25, 0.17, 0.094];
/** Bare topsoil, the same washed out on slopes, and the needle litter under trees. */
const SOIL: RGB = [0.135, 0.086, 0.045];
const SUBSOIL: RGB = [0.235, 0.145, 0.072];
const LITTER: RGB = [0.15, 0.088, 0.04];

const biome = newBiome();
const col = [0, 0, 0, 0];
const blend = (c: RGB, t: number, grass: number) => {
  for (let i = 0; i < 3; i++) col[i]! += (c[i]! - col[i]!) * t;
  col[3]! += (grass - col[3]!) * t;
};

const chunkCache = new Map<string, Float32Array>();
function plantsOf(cx: number, cz: number): Float32Array {
  const key = `${cx},${cz}`;
  let p = chunkCache.get(key);
  if (!p) {
    if (chunkCache.size > 400) chunkCache.clear();
    chunkCache.set(key, (p = chunkProps(cx, cz)));
  }
  return p;
}

/** How deeply trees shade each vertex of a tile, 0..1. Tiles too far away to show it skip the work. */
/** How much the river and its floods shape the ground: all of the valley, and the gorge it leaves through. */
const riverside = (lx: number, lz: number): number =>
  Math.max(valleyWeight(lx, lz), smoothstep(200, 240, lz) * smoothstep(860, 820, lz) * smoothstep(560, 520, Math.abs(lx)));

/** The crust beside the lava. */
const lavaNear = (x: number, z: number): number => Math.max(lavaAt(x + 4, z), lavaAt(x - 4, z), lavaAt(x, z + 4), lavaAt(x, z - 4));

const shade = new Float32Array((SEG + 1) ** 2);
function castShade(size: number, x0: number, z0: number): void {
  shade.fill(0);
  if (size > CHUNK * 2) return;
  const step = size / SEG;
  const n = size / CHUNK;
  for (let j = -1; j <= n; j++) for (let i = -1; i <= n; i++) {
    const p = plantsOf(Math.floor(x0 / CHUNK) + i, Math.floor(z0 / CHUNK) + j);
    for (let k = 0; k < p.length; k += PROP_STRIDE) {
      const scale = p[k + 3]!;
      if (p[k + 6]! >= Kind.rock || p[k + 6] === Kind.dead || scale < 0.45) continue;
      const reach = (p[k + 6] === Kind.bamboo ? 2.4 : 6.2) * scale;
      const [px, pz] = [p[k]! - x0, p[k + 2]! - z0];
      for (let v = Math.max(0, Math.ceil((pz - reach) / step)); v <= Math.min(SEG, (pz + reach) / step); v++) {
        for (let u = Math.max(0, Math.ceil((px - reach) / step)); u <= Math.min(SEG, (px + reach) / step); u++) {
          const d = Math.hypot(u * step - px, v * step - pz) / reach;
          const at = v * (SEG + 1) + u;
          shade[at] = Math.min(1, shade[at]! + 1.15 * smoothstep(1, 0.35, d));
        }
      }
    }
  }
}

/** Metres between the points of the tile being coloured, beyond which an edge must be soft not to show as steps. */
let grain = 0;

function surface(x: number, y: number, z: number, slope: number, under: number): void {
  const b = biomeAt(x, z, biome);
  const n = noise(x / 37, z / 37, WORLD_SEED + 70);
  const m = noise(x / 11, z / 11, WORLD_SEED + 71);
  [col[0], col[1], col[2]] = GRASS;
  col[3] = 0.95;
  blend(LUSH, smoothstep(-0.1, 0.7, n + m * 0.3), 1);
  blend(DRY, smoothstep(0.1, 0.8, -n + m * 0.35) * 0.6, 0.8);
  blend(FOREST, b.bamboo * 0.7, 0.35);
  blend(STRAW, b.savanna * (0.88 + n * 0.12), 0.9);
  blend(STEPPE, b.steppe * (0.8 + n * 0.15), 0.9);
  blend(NEEDLES, b.taiga * (0.72 + n * 0.2), 0.5);
  blend(MOOR, b.alpine * (0.8 + n * 0.2), 0.45);
  const own = sakuraWeight(x, z);
  // Rain gathers in the hollows: the grass is fuller there, and thin on the crests.
  const { wet: seep, ice: glacial } = moistureAt(x, z);
  const green = (1 - own) * (1 - b.desert - b.ice - b.demon) * smoothstep(300, 420, Math.hypot(x, z));
  if (green > 0) {
    blend(LUSH, green * smoothstep(0.3, 0.75, seep + m * 0.1) * 0.5, 1);
    blend(MOOR, green * smoothstep(38, 90, y + n * 14) * 0.55, 0.55);
  }
  // Where plants cannot hold, the ground itself shows.
  const fine = noise(x / 4.2, z / 4.2, WORLD_SEED + 73);
  const wild = (1 - own * 0.65) * (1 - b.savanna * 0.6);
  // Thin turf on dry rises wears through in patches.
  blend(SOIL, smoothstep(0.24, 0.52, fine * 0.5 + m * 0.45 - n * 0.3) * 0.65 * wild, 0.3);
  // Rain strips the topsoil from slopes, down to the lighter earth below.
  blend(SUBSOIL, smoothstep(0.55, 0.95, slope + fine * 0.22 + m * 0.1) * 0.8 * wild, 0.2);
  // Little light and a mat of needles keep grass out from under the trees.
  blend(LITTER, smoothstep(0.35, 1, under + fine * 0.35) * 0.38 * (1 - own * 0.4), 0.35);
  // Ground near water never dries out: roots bind it, and turf covers it almost to the edge.
  const stream = x > -5 && z > -31 && z < 50 && x < 215 ? outletDistance(x, z) + m * 1.2 : 99;
  const rim = Math.hypot(x, z + 26) < 48 ? pondShore(x, z) : 9;
  const moist = Math.max(1 - smoothstep(4, 9, stream), 1 - smoothstep(1.35, 2.3, rim + m * 0.15));
  blend(GRASS, moist * 0.85, 1);
  blend(SEDGE, moist * smoothstep(-0.25, 0.35, m + fine * 0.5) * 0.8, 1);
  // Sand lies where the wind can leave it: on the plains and in the lee, not on the mountains that wall them in.
  if (b.desert > 0.1) {
    const sandy = smoothstep(0.25, 0.7, b.desert + m * 0.08);
    blend(BARREN, sandy, 0.05);
    blend(SAND, sandy * smoothstep(0.62, 0.3, slope + m * 0.1) * smoothstep(64, 34, y + n * 12), 0);
  }
  if (b.desert + b.savanna > 0) {
    // Water brings life: a green ring around every hole.
    const wet = oasisDistance(x, z);
    blend(GRASS, smoothstep(24, 5, wet + m * 7), 0.95);
    blend(MUD, smoothstep(2.5, 0, wet + m), 0.1);
  }
  const brook = y > WATER_Y + 0.2 && b.demon < 0.5 ? waterNear(x, z, 14) : null;
  if (brook && brook.edge < 9 && brook.level > WATER_Y + 0.3) {
    blend(SEDGE, smoothstep(9, 3, brook.edge + m * 2) * (1 - b.ice) * (1 - smoothstep(0.5, 1, slope)) * 0.8, 1);
    blend(SILT, smoothstep(2.4, 0.8, brook.edge + m * 0.8), 0);
  }
  const sea = x * x + z * z > 160000 ? shoreAt(x, z).inland : 999;
  if (sea < 40 && y < WATER_Y + 4) blend(BEACH, smoothstep(3.4, 2, y - WATER_Y + m * 0.7) * smoothstep(40, 24, sea) * (1 - Math.max(own, riverside(SAKURA.x - x, SAKURA.z - z))), 0);
  if (b.demon > 0) {
    // Cracked brown earth first, then red, then ashes.
    blend(BARREN, smoothstep(0.02, 0.2, b.demon + m * 0.05 + fine * 0.05), 0);
    blend(RED, smoothstep(0.24, 0.45, b.demon + m * 0.12 + n * 0.12 + fine * 0.06) * 0.85, 0);
    blend(ASH, smoothstep(0.5, 0.78, b.demon + m * 0.14 + n * 0.16), 0);
    blend(BASALT, lavaNear(x, z) * b.demon, 0);
  }
  // Waves sort the shores of large waters into gravel; pond and stream have none.
  blend(SHORE, (1 - b.ice) * (1 - b.demon) * (1 - smoothstep(WATER_Y + 0.25, WATER_Y + 1.1 + m * 0.5, y)) * smoothstep(2, 2.8, rim) * smoothstep(3, 8, stream) * (1 - Math.max(own, riverside(SAKURA.x - x, SAKURA.z - z))), 0);
  // Still water drops its silt: a mud bed, a wet edge, then sedge and turf. Gravel only where the falls and the outlet stir it.
  if (rim < 2) {
    const wet = rim + m * 0.05 + fine * 0.04;
    blend(MUD, 1 - smoothstep(1.02, 1.1, wet), 0.1);
    const stirred = Math.max(smoothstep(7, 2.5, Math.hypot(x + 6, z + 21)), smoothstep(5, 2, Math.hypot(x - 12, z + 23)));
    blend(SILT, stirred * (1 - smoothstep(1.05, 1.2, rim)) * 0.9, 0);
  }
  if (stream < 3) blend(MUD, (1 - smoothstep(1.5, 2.6, stream)) * (1 - smoothstep(WATER_Y + 0.1, WATER_Y + 0.6, y)) * 0.75, 0.1);
  if (x < -10 && x > -95 && z < -10 && z > -75) blend(SILT, 1 - smoothstep(1.1, 2.3, creekDistance(x, z) + m * 0.5), 0);
  // People come down here for water: the way to the shore is trodden bare.
  blend(PATH, (1 - smoothstep(0.2, 2.8, Math.hypot(Math.max(0, Math.abs(x - 2.4) - 0.8), Math.max(0, Math.abs(z + 0.5) - 5)) + m)) * 0.4, 0.45);
  blend(PATH, 1 - smoothstep(z < 8 && z > -62 && x > 0 ? 1.15 : 0.7, (z < 8 && z > -62 && x > 0 ? 1.55 : 2.6) + m * 0.5, pathDistance(x, z)), 0);
  blend(PATH, 1 - smoothstep(2.9, 3.6 + m * 0.5, Math.hypot(x - PAVILION.x, z - PAVILION.z)), 0);
  if (own > 0) {
    const [lx, lz] = [SAKURA.x - x, SAKURA.z - z];
    // Tended moss gardens: deep green, short by the water, bare under the paving.
    blend(MOSS, own * (0.55 + n * 0.3), 0.72);
    const shore = shoreDistance(lx, lz);
    const [creek] = gardenCreek(lx, lz);
    // Dry rises away from the water wear thin; shaded ground under the crowns is litter and bare earth.
    blend(DRY, own * smoothstep(8, 26, shore) * smoothstep(0.1, 0.7, -n + m * 0.5) * 0.28, 0.8);
    blend(SOIL, own * smoothstep(0.3, 0.6, fine * 0.55 + m * 0.5) * smoothstep(6, 12, Math.min(shore, creek)) * 0.35, 0.35);
    blend(LITTER, own * smoothstep(0.4, 1, under + fine * 0.3) * 0.5, 0.3);
    blend(PATH, own * (1 - smoothstep(-0.6, 1.5 + m * 0.5, walkDistance(lx, lz))) * 0.8, 0);
    // The same order as by the valley pond: mud bed, wet rim, sedge, then turf that never dries out.
    const damp = Math.max(1 - smoothstep(3.5, 9, shore + m), 1 - smoothstep(2.2, 6.5, creek + m));
    blend(GRASS, own * damp * 0.95, 1);
    blend(SEDGE, own * damp * smoothstep(-0.3, 0.35, m + fine * 0.5) * 0.85, 1);
    const wet = shore + m * 0.5 + fine * 0.4;
    blend(MUD, own * (1 - smoothstep(1.3, 2.3, wet)), 0.1);
    // Running water keeps its bed washed: gravel in the creeks, and where the falls stir the pool.
    const stirred = Math.max((1 - smoothstep(0.9, 1.7, creek + m * 0.4)) * 0.55, smoothstep(5, 2.5, Math.hypot(lx + 55, lz - 28.5)) * (1 - smoothstep(0.8, 1.8, wet)));
    blend(MUD, own * (1 - smoothstep(1, 2, creek + m * 0.4)) * 0.7, 0.1);
    blend(SILT, own * stirred * 0.9, 0);
  }
  if (own < 1) {
    const vale = riverside(SAKURA.x - x, SAKURA.z - z);
    if (vale > 0) {
      const [lx, lz] = [SAKURA.x - x, SAKURA.z - z];
      const k = vale * (1 - own);
      const [bank, build] = riverBank(lx, lz);
      blend(DRY, k * (0.1 + n * 0.25) * smoothstep(10, 26, bank), 0.85);
      // Floods leave silt behind, so the meadows by the river are the lushest.
      const damp = Math.max(1 - smoothstep(6, 17, bank + m * 2), hollowAt(lx, lz));
      blend(GRASS, k * damp * 0.9, 1);
      blend(SEDGE, k * damp * smoothstep(-0.3, 0.35, m + fine * 0.5) * 0.85, 1);
      blend(PATH, k * soilAt(lx, lz), 0);
      const wet = bank + m * 0.9 + fine * 0.6;
      blend(MUD, k * (1 - smoothstep(1.2, 2.6, wet)), 0.1);
      // Sand and fine gravel on the bars inside the bends, washed clean by every flood.
      const bar = Math.max(0, build);
      blend(SHORE, (1 - b.ice) * (1 - b.demon) * k * smoothstep(0.1, 0.4, bar) * (1 - smoothstep(1.5 + bar * 4, 2.5 + bar * 7, wet)), 0);
    }
  }
  // White coral sand under warm seas; old coral rock shows on the rises.
  const reef = y < WATER_Y - 0.5 && z > 400 ? Math.max(reefAt(x, z), 0.35) : 0;
  if (reef > 0) blend(SEABED, reef * smoothstep(1, 0.45, slope), 0);
  // Snow thins out into patches that hide in the hollows.
  const cold = frostAt(x, z) * (1 - Math.max(own, valleyWeight(SAKURA.x - x, SAKURA.z - z)));
  const frost = clamp(cold * 1.3 - 0.15 + (fine * 0.3 - n * 0.3) * (1 - Math.abs(cold * 2 - 1)), 0, 1);
  blend(SNOW, Math.max((1 - smoothstep(0, 0.3, b.demon)) * snowAt(x, y, z, n), smoothstep(0.35, 0.75, b.ice + m * 0.08), frost), 0);
  blend(b.ice > 0.45 ? CRAG : b.demon > 0.6 ? BASALT : b.demon > 0.35 ? RED : b.demon > 0.1 ? CRAG : b.desert > 0.4 || b.alpine + b.steppe > 0.4 ? CRAG : ROCK, smoothstep(b.desert > 0.4 ? 0.6 : 0.75, b.desert > 0.4 ? 0.95 : 1.25, slope + m * 0.12), 0);
  // Walls are ice where a glacier lies against them, and rock above it.
  if (b.ice > 0.45) blend(GLACIER, smoothstep(0.75, 1.25, slope + m * 0.12) * Math.max(smoothstep(0.3, 0.55, glacial), smoothstep(24, 7, y + m * 5)), 0);
  if (b.ice > 0.45) blend(GLACIER, Math.max(smoothstep(0.5, 0.85, glacial + m * 0.12) * smoothstep(-0.2, 0.35, n + m * 0.5) * 0.55, frozenAt(x, z) * 0.9), 0);
  if (b.demon > 0.5) blend(GLOOM, riftAt(x, z) * smoothstep(20, 4, y), 0);
  if (b.demon > 0.5) blend(LAVA, lavaAt(x, z, grain) * smoothstep(0.5, 0.9, b.demon), 0);
  // Ground buried under the rock face grows nothing that could poke through it.
  if (CRAGS.some((c) => Math.abs(x - c.x) < c.reach + 1 && Math.abs(z - c.z) < c.reach + 1) && [0, 1, 2, 3].some((k) => cragTop(x + ((k & 1) * 2 - 1) * 0.8, z + ((k >> 1) * 2 - 1) * 0.8) > y)) col[3] = 0;
}

const N = SEG + 1;
const PAD = N + 2;
const heights = new Float64Array(PAD * PAD);

/** Builds one terrain tile. Runs in the worker, or on the main thread as a fallback. */
export function buildTile(size: number, ix: number, iz: number): TileData {
  const step = size / SEG;
  grain = Math.max(0, step - 1);
  const x0 = ix * size;
  const z0 = iz * size;
  for (let j = 0; j < PAD; j++) {
    for (let i = 0; i < PAD; i++) heights[j * PAD + i] = heightAt(x0 + (i - 1) * step, z0 + (j - 1) * step);
  }
  castShade(size, x0, z0);
  const H = (i: number, j: number) => heights[(j + 1) * PAD + i + 1]!;

  const position = new Float32Array(TILE_VERTS * 3);
  const normal = new Int8Array(TILE_VERTS * 4);
  const color = new Uint8Array(TILE_VERTS * 4);
  const morph = new Float32Array(TILE_VERTS * 2);
  let minY = Infinity;
  let maxY = -Infinity;

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const v = j * N + i;
      const y = H(i, j);
      const x = x0 + i * step;
      const z = z0 + j * step;
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      position.set([x, y, z], v * 3);
      const gx = (H(i + 1, j) - H(i - 1, j)) / (2 * step);
      const gz = (H(i, j + 1) - H(i, j - 1)) / (2 * step);
      const inv = 127 / Math.hypot(gx, 1, gz);
      normal.set([-gx * inv, inv, -gz * inv], v * 4);
      surface(x, y, z, Math.hypot(gx, gz), shade[v]!);
      for (let k = 0; k < 4; k++) color[v * 4 + k] = Math.round(col[k]! * 255);
      // The parent grid keeps even vertices; odd ones lie on its edges or diagonals.
      const oi = i & 1;
      const oj = j & 1;
      morph[v * 2] = oi && oj ? (H(i + 1, j - 1) + H(i - 1, j + 1)) / 2
        : oi ? (H(i + 1, j) + H(i - 1, j)) / 2
        : oj ? (H(i, j + 1) + H(i, j - 1)) / 2
        : y;
      morph[v * 2 + 1] = size;
    }
  }
  // Skirts hang below each edge and hide hairline cracks between detail levels.
  const drop = step * 1.5;
  for (let k = 0; k < SEG * 4; k++) {
    const src = edgeVertex(k);
    const v = N * N + k;
    position.set([position[src * 3]!, position[src * 3 + 1]! - drop, position[src * 3 + 2]!], v * 3);
    normal.copyWithin(v * 4, src * 4, src * 4 + 4);
    color.copyWithin(v * 4, src * 4, src * 4 + 4);
    morph[v * 2] = morph[src * 2]! - drop;
    morph[v * 2 + 1] = size;
  }
  return { position, normal, color, morph, minY, maxY };
}

/** Walks the tile border: top, right, bottom, left. */
function edgeVertex(k: number): number {
  const side = Math.floor(k / SEG);
  const t = k % SEG;
  if (side === 0) return t;
  if (side === 1) return t * N + SEG;
  if (side === 2) return SEG * N + SEG - t;
  return (SEG - t) * N;
}

/** Every second vertex, without skirts. */
export function coarseIndex(): Uint16Array {
  const out: number[] = [];
  for (let j = 0; j < SEG; j += 2) for (let i = 0; i < SEG; i += 2) {
    const a = j * N + i;
    out.push(a, a + 2 * N, a + 2, a + 2, a + 2 * N, a + 2 * N + 2);
  }
  return new Uint16Array(out);
}

/** Every vertex, with skirts. */
export function tileIndex(): Uint16Array {
  const out: number[] = [];
  for (let j = 0; j < SEG; j++) {
    for (let i = 0; i < SEG; i++) {
      const a = j * N + i;
      out.push(a, a + N, a + 1, a + 1, a + N, a + N + 1);
    }
  }
  const loop = SEG * 4;
  for (let k = 0; k < loop; k++) {
    const next = (k + 1) % loop;
    const a = edgeVertex(k);
    const b = edgeVertex(next);
    out.push(a, b, N * N + k, b, N * N + next, N * N + k);
  }
  return new Uint16Array(out);
}

/** Border position of a vertex, or -1 inside the tile. Corners start a side. */
const rimOf = new Int16Array(N * N).fill(-1);
for (let k = 0; k < SEG * 4; k++) rimOf[edgeVertex(k)] = k;

/**
 * The fewest triangles that stay within `tolerance` metres of the full tile: right triangles split in
 * half only where the ground bends or changes colour, always together with their neighbour, so no
 * cracks open. Cliffs count by their distance to the surface, not by height.
 */
export function thinIndex(t: Pick<TileData, 'position' | 'normal' | 'color'>, tolerance: number): Uint16Array {
  const { position, normal, color } = t;
  const step = position[3]! - position[0]!;
  const error = new Float32Array(N * N);
  // Every triangle of the hierarchy, the smallest first; each hands its error on to its parent.
  const smallest = SEG * SEG;
  const total = smallest * 2 - 2;
  for (let i = total - 1; i >= 0; i--) {
    let id = i + 2;
    let [ax, ay, bx, by, cx, cy] = [0, 0, 0, 0, 0, 0];
    if (id & 1) bx = by = cx = SEG;
    else ax = ay = cy = SEG;
    while ((id >>= 1) > 1) {
      const [mx, my] = [(ax + bx) >> 1, (ay + by) >> 1];
      if (id & 1) { bx = ax; by = ay; ax = cx; ay = cy; } else { ax = bx; ay = by; bx = cx; by = cy; }
      cx = mx;
      cy = my;
    }
    const [a, b] = [ay * N + ax, by * N + bx];
    const m = ((ay + by) >> 1) * N + ((ax + bx) >> 1);
    const off = (arr: ArrayLike<number>, stride: number, o: number): number =>
      Math.abs((arr[a * stride + o]! + arr[b * stride + o]!) / 2 - arr[m * stride + o]!);
    const bend = off(position, 3, 1) * (normal[m * 4 + 1]! / 127);
    const contrast = Math.max(off(color, 4, 0), off(color, 4, 1), off(color, 4, 3) * 0.5) / 255 + (off(normal, 4, 0) + off(normal, 4, 2)) / 508;
    const own = Math.max(bend, contrast * Math.hypot(ax - bx, ay - by) * step * 0.25);
    error[m] = Math.max(error[m]!, own);
    if (i < total - smallest) {
      error[m] = Math.max(error[m]!, error[((ay + cy) >> 1) * N + ((ax + cx) >> 1)]!, error[((by + cy) >> 1) * N + ((bx + cx) >> 1)]!);
    }
  }
  const out: number[] = [];
  const skirt = (a: number, b: number): void => {
    const [ka, kb] = [rimOf[a]!, rimOf[b]!];
    if (ka < 0 || kb < 0) return;
    const gap = (kb - ka + SEG * 4) % (SEG * 4);
    const [from, to, kf, kt] = gap <= SEG ? [a, b, ka, kb] : [b, a, kb, ka];
    // Both ends on the border is not enough: a diagonal may join two sides.
    const same = Math.floor(from / N) === Math.floor(to / N) || from % N === to % N;
    if (same) out.push(from, to, N * N + kf, to, N * N + kt, N * N + kf);
  };
  const walk = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number): void => {
    const [mx, my] = [(ax + bx) >> 1, (ay + by) >> 1];
    if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && error[my * N + mx]! > tolerance) {
      walk(cx, cy, ax, ay, mx, my);
      walk(bx, by, cx, cy, mx, my);
      return;
    }
    const [a, b, c] = [ay * N + ax, by * N + bx, cy * N + cx];
    out.push(a, b, c);
    skirt(a, b);
    skirt(b, c);
    skirt(c, a);
  };
  walk(0, 0, SEG, SEG, SEG, 0);
  walk(SEG, SEG, 0, 0, 0, SEG);
  return new Uint16Array(out);
}
