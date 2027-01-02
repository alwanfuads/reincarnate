import { CHUNK, FOOTBRIDGES, Kind, PROP_STRIDE, WATER_Y, biomeAt, chunkProps, heightAt, frostAt, lavaAt, riftAt, rangeAt, moistureAt, frozenAt, waterNear, snowAt, shoreAt, pathDistance, roadDistance, sakuraWeight, smoothstep, valleyWeight, walkDistance, SAKURA, newBiome } from '@reincarnate/shared';

/** Pixels along one side of a piece of the map, and metres per pixel. */
export const MAP_PX = 32;
export const MAP_SCALE = 2;
export const MAP_SIDE = MAP_PX * MAP_SCALE;

type RGB = readonly [number, number, number];
const MEADOW: RGB = [126, 140, 92];
const GARDEN: RGB = [150, 150, 112];
const VALE: RGB = [140, 142, 96];
const SNOW: RGB = [226, 232, 238];
const BAMBOO: RGB = [98, 126, 78];
const SAND: RGB = [212, 178, 124];
const STRAW: RGB = [196, 170, 96];
const MOOR: RGB = [150, 138, 102];
const BARREN: RGB = [176, 136, 98];
const RED: RGB = [168, 92, 62];
const ASH: RGB = [72, 62, 64];
/** Water of the glaciers, milky with ground stone. */
const MELT: RGB = [134, 190, 206];
const GLOOM: RGB = [26, 20, 26];
const GLACIER: RGB = [132, 178, 204];
/** Summits of the black mountains catch the light. */
const CREST: RGB = [142, 126, 124];
/** Bare rock between the snows. */
const SLATE: RGB = [112, 120, 134];
const LUSH: RGB = [92, 126, 74];
const LAVA: RGB = [238, 98, 38];
const STEPPE: RGB = [170, 164, 104];
const TAIGA: RGB = [88, 116, 88];
const ISLE: RGB = [112, 146, 84];
const BEACH: RGB = [226, 208, 166];
const WAY: RGB = [226, 208, 166];
const ROCK: RGB = [134, 128, 116];
/** High dry country, as on a relief map. */
const UPLAND: RGB = [164, 144, 112];
const SHALLOW: RGB = [104, 164, 164];
const DEEP: RGB = [52, 104, 120];
const biome = newBiome();

/** One piece of the painted map, as RGBA: ground and water shaded by their height, ways, and crowns of trees. */
export function buildMap(ix: number, iz: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(MAP_PX * MAP_PX * 4);
  const [x0, z0] = [ix * MAP_SIDE, iz * MAP_SIDE];
  const row = MAP_PX + 1;
  const h = new Float32Array(row * row);
  for (let j = 0; j < row; j++) for (let i = 0; i < row; i++) h[j * row + i] = heightAt(x0 + i * MAP_SCALE, z0 + j * MAP_SCALE);
  const c = [0, 0, 0];
  const mix = (to: RGB, t: number) => { for (let k = 0; k < 3; k++) c[k]! += (to[k]! - c[k]!) * t; };
  for (let j = 0; j < MAP_PX; j++) for (let i = 0; i < MAP_PX; i++) {
    const [x, z] = [x0 + (i + 0.5) * MAP_SCALE, z0 + (j + 0.5) * MAP_SCALE];
    const y = h[j * row + i]!;
    const [dx, dz] = [(h[j * row + i + 1]! - y) / MAP_SCALE, (h[(j + 1) * row + i]! - y) / MAP_SCALE];
    const b = biomeAt(x, z, biome);
    [c[0], c[1], c[2]] = MEADOW as [number, number, number];
    mix(GARDEN, sakuraWeight(x, z));
    mix(VALE, valleyWeight(SAKURA.x - x, SAKURA.z - z) * 0.8);
    mix(STEPPE, b.steppe);
    mix(STRAW, b.savanna);
    mix(TAIGA, b.taiga);
    mix(MOOR, b.alpine);
    mix(ISLE, b.jungle);
    const range = rangeAt(x, z);
    if (range > 0) {
      mix(UPLAND, smoothstep(4, 60, range) * 0.75);
      mix(SNOW, (1 - b.demon) * snowAt(x, y, z));
    }
    const cold = frostAt(x, z) * (1 - Math.max(sakuraWeight(x, z), valleyWeight(SAKURA.x - x, SAKURA.z - z)));
    mix(SNOW, Math.max(smoothstep(0.35, 0.75, b.ice), cold));
    mix(BAMBOO, b.bamboo);
    mix(BARREN, smoothstep(0.02, 0.2, b.demon));
    mix(RED, smoothstep(0.24, 0.45, b.demon) * 0.85);
    mix(ASH, smoothstep(0.5, 0.78, b.demon));
    mix(SAND, b.desert * (1 - smoothstep(34, 70, y) * 0.45));
    // Greener where water gathers, blue where glaciers lie.
    const { wet, ice } = moistureAt(x, z);
    if (b.desert + b.ice + b.demon < 0.5) mix(LUSH, smoothstep(0.3, 0.8, wet) * 0.35);
    if (b.ice > 0.45) mix(GLACIER, Math.max(smoothstep(0.35, 0.75, ice) * 0.5, frozenAt(x, z) * 0.8));
    mix(b.ice > 0.45 ? SLATE : b.demon > 0.4 ? (b.demon > 0.8 ? ASH : RED) : ROCK, smoothstep(0.55, 1.3, Math.hypot(dx, dz)) * 0.85);
    if (b.demon > 0.5) {
      mix(CREST, smoothstep(70, 230, y) * 0.8);
      mix(GLOOM, riftAt(x, z));
      mix(LAVA, lavaAt(x, z));
    }
    if (y < WATER_Y + 3 && b.ice + b.demon < 0.5 && shoreAt(x, z).inland < 26) mix(BEACH, smoothstep(3, 1.5, y - WATER_Y) * 0.8);
    const way = Math.min(pathDistance(x, z) - 0.9, walkDistance(SAKURA.x - x, SAKURA.z - z) - 0.4, roadDistance(SAKURA.x - x, SAKURA.z - z) - 1.1);
    mix(WAY, smoothstep(1.3, 0, way) * 0.9);
    const light = b.demon > 0.5 ? Math.max(0.42, Math.min(1.5, 1 + (dx + dz) * 0.34)) : Math.max(0.62, Math.min(1.28, 1 + (dx + dz) * 0.42));
    for (let k = 0; k < 3; k++) c[k]! *= light;
    const brook = y > WATER_Y && b.demon < 0.5 ? waterNear(x, z, 8) : null;
    if (brook && brook.level > y - 0.2 && brook.edge < 0.8) mix(SHALLOW, smoothstep(1, -0.4, brook.edge) * 0.85);
    if (y < WATER_Y) {
      // Shelves are pale and the deeps dark, as in an atlas.
      const d = smoothstep(0, 4, WATER_Y - y) * 0.72 + smoothstep(4, 30, WATER_Y - y) * 0.45 + smoothstep(30, 110, WATER_Y - y) * 0.3;
      for (let k = 0; k < 3; k++) c[k] = SHALLOW[k]! + (DEEP[k]! - SHALLOW[k]!) * d;
      if (b.ice > 0 && shoreAt(x, z).inland > 0) mix(MELT, b.ice * 0.75);
    }
    for (const g of FOOTBRIDGES) {
      const [ux, uz] = [g.b[0] - g.a[0], g.b[1] - g.a[1]];
      const t = Math.max(0, Math.min(1, ((x - g.a[0]) * ux + (z - g.a[1]) * uz) / (ux * ux + uz * uz)));
      if (Math.hypot(x - g.a[0] - ux * t, z - g.a[1] - uz * t) < g.hw + 0.5) [c[0], c[1], c[2]] = [178, 78, 58];
    }
    out.set([c[0]!, c[1]!, c[2]!, 255], (j * MAP_PX + i) * 4);
  }
  // Crowns as soft dots, pink where cherries stand.
  const n = MAP_SIDE / CHUNK;
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
    const p = chunkProps(Math.floor(x0 / CHUNK) + a, Math.floor(z0 / CHUNK) + b);
    for (let k = 0; k < p.length; k += PROP_STRIDE) {
      const kind = p[k + 6]!;
      const scale = p[k + 3]!;
      if (kind >= Kind.rock || scale < 0.5) continue;
      const tint: RGB = kind === Kind.peach || kind === Kind.sakura || kind === Kind.weeping ? [226, 158, 172] : kind === Kind.bamboo ? [72, 108, 58] : kind === Kind.dead ? [44, 36, 38] : kind === Kind.acacia ? [122, 122, 62] : [70, 94, 60];
      const r = Math.max(0.7, 1.25 * scale);
      const [px, pz] = [(p[k]! - x0) / MAP_SCALE, (p[k + 2]! - z0) / MAP_SCALE];
      for (let v = Math.max(0, Math.floor(pz - r)); v <= Math.min(MAP_PX - 1, pz + r); v++) for (let u = Math.max(0, Math.floor(px - r)); u <= Math.min(MAP_PX - 1, px + r); u++) {
        const w = 0.72 * smoothstep(r, r * 0.3, Math.hypot(u + 0.5 - px, v + 0.5 - pz));
        for (let q = 0; q < 3; q++) out[(v * MAP_PX + u) * 4 + q]! += (tint[q]! - out[(v * MAP_PX + u) * 4 + q]!) * w;
      }
    }
  }
  return out;
}
