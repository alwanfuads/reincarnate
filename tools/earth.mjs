// Draws the coastline of Asia (Natural Earth, public domain) as a small grid for shared/src/earth.ts.
//   npm pack world-atlas topojson-client, unpack or install them anywhere, then
//   node tools/earth.mjs <folder with node_modules>
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const dir = process.argv[2];
const { feature } = createRequire(join(dir, 'x.js'))('topojson-client');
const topo = JSON.parse(readFileSync(join(dir, 'node_modules/world-atlas/land-50m.json'), 'utf8'));

/** Degrees per cell; rows are equal steps of the Miller projection, whose unit is a degree at the equator. */
const CELL = 0.3;
const WEST = 24.5;
const COLS = 557;
const miller = (lat) => (1.25 * Math.log(Math.tan(Math.PI / 4 + (0.4 * lat * Math.PI) / 180)) * 180) / Math.PI;
const TOP = miller(82);
const ROWS = Math.round((TOP - miller(-12.5)) / CELL);

/** What belongs to Asia, with all of New Guinea: along the Urals, the Caucasus, the Bosporus, Suez and the Red Sea. */
const ASIA = [
  [66, 82], [66, 69], [62, 66.5], [58.5, 62], [59, 58], [56.5, 54], [57, 51.5], [52, 50.5], [50, 47.5], [46.5, 45], [43, 44.3], [38.5, 45], [36.7, 45.3], [31, 43.5], [29.1, 41.3], [28.9, 40.95], [27.6, 40.7], [26.5, 40.3], [25.9, 39.9], [26, 38.2], [27, 36.6],
  [28.5, 34.5], [32.3, 32], [32.5, 30], [33.6, 28], [36, 24], [38.5, 19], [42, 14.5], [43.3, 12.6], [51, 13], [54, 8], [90, -11], [120, -12], [151.3, -12], [151.3, -8.6], [147.9, -6.3], [147.5, 0], [150, 30], [162, 48], [172, 53], [190.9, 64], [190.9, 82],
].map(([lon, lat]) => [(lon - WEST) / CELL, (TOP - miller(lat)) / CELL]);

const rows = Array.from({ length: ROWS }, () => []);
const land = feature(topo, topo.objects.land);
for (const f of land.features ?? [land]) {
  const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const polygon of polygons) for (const ring of polygon) for (const shift of [-360, 0, 360]) {
    // Rings that cross 180 degrees are unrolled; the one around the pole is closed beneath it.
    const open = [];
    for (const [lon, lat] of ring) {
      const last = open.at(-1)?.[0] ?? lon;
      open.push([lon + 360 * Math.round((last - lon) / 360), lat]);
    }
    if (Math.abs(open.at(-1)[0] - open[0][0]) > 180) open.push([open.at(-1)[0], -89], [open[0][0], -89], open[0]);
    const pts = open.map(([lon, lat]) => [(lon + shift - WEST) / CELL, (TOP - miller(Math.max(-89, lat))) / CELL]);
    for (let i = 0; i < pts.length - 1; i++) {
      const [[ax, ay], [bx, by]] = [pts[i], pts[i + 1]];
      for (let r = Math.max(0, Math.ceil(Math.min(ay, by) - 0.5)); r < ROWS && r + 0.5 < Math.max(ay, by); r++) {
        rows[r].push(ax + ((r + 0.5 - ay) / (by - ay)) * (bx - ax));
      }
    }
  }
}
// Every row as the lengths of its runs, water first.
const text = rows.map((cuts, r) => {
  const line = new Uint8Array(COLS);
  cuts.sort((a, b) => a - b);
  for (let i = 0; i + 1 < cuts.length; i += 2) for (let c = Math.max(0, Math.ceil(cuts[i] - 0.5)); c < COLS && c + 0.5 < cuts[i + 1]; c++) line[c] = 1;
  const edge = [];
  ASIA.forEach(([ax, ay], i) => {
    const [bx, by] = ASIA[(i + 1) % ASIA.length];
    if (ay > r + 0.5 !== by > r + 0.5) edge.push(ax + ((r + 0.5 - ay) / (by - ay)) * (bx - ax));
  });
  edge.sort((a, b) => a - b);
  for (let c = 0; c < COLS; c++) if (edge.filter((e) => e < c + 0.5).length % 2 === 0) line[c] = 0;
  const runs = [];
  let [on, n] = [0, 0];
  for (const v of line) {
    if (v !== on) { runs.push(n); [on, n] = [v, 0]; }
    n++;
  }
  return runs.map((v) => v.toString(36)).join(' ');
}).join(',');
writeFileSync(new URL('../shared/src/earth.ts', import.meta.url), `/** Land and water of Asia, drawn by tools/earth.mjs from Natural Earth (public domain). */
export const EARTH = { west: ${WEST}, top: ${TOP.toFixed(4)}, cell: ${CELL}, cols: ${COLS}, rows: ${ROWS} } as const;
/** Every row from north to south as the lengths of its runs in base 36, water first; the last run is left out. */
export const EARTH_ROWS = '${text}';
`);
console.log(`${COLS} x ${ROWS}, ${Math.round(text.length / 1024)} KB`);
