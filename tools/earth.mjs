// Draws the map of Asia as small grids for shared/src/earth.ts:
//   coastline, lakes and rivers from Natural Earth (public domain),
//   heights and depths from the Terrain Tiles on AWS (SRTM, GMTED2010 and ETOPO1; USGS, NASA and NOAA),
//   climates from the Koeppen-Geiger map of Rubel, Brugger, Haslinger and Auer (2017), as packed in kgcpy.
// node tools/earth.mjs <folder with node_modules of topojson-client, world-atlas and shapefile> \
//   <folder with the unpacked 50m_lakes and 50m_rivers_lake_centerlines of naturalearth.s3.amazonaws.com/50m_physical> \
//   <folder with the tiles of zoom 4 of elevation-tiles-prod/terrarium as column_row.png, columns beyond 15 for the far east> \
//   <kmz_int_reshape.png of the Python package kgcpy>
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import sharp from 'sharp';

const [modules, natural, tiles, koeppen] = process.argv.slice(2);
const load = createRequire(join(modules, 'x.js'));
const { feature } = load('topojson-client');
const topo = JSON.parse(readFileSync(join(modules, 'node_modules/world-atlas/land-50m.json'), 'utf8'));
const shapes = async (name) => {
  const dir = readdirSync(natural).find((d) => d.startsWith('50m') && d.endsWith(name));
  return (await load('shapefile').read(join(natural, dir, `ne_50m_${name}.shp`))).features.filter((f) => f.geometry);
};

/** Degrees per cell; rows are equal steps of the Miller projection, whose unit is a degree at the equator. */
const CELL = 0.2;
const WEST = 40;
const COLS = 600;
const miller = (lat) => (1.25 * Math.log(Math.tan(Math.PI / 4 + (0.4 * lat * Math.PI) / 180)) * 180) / Math.PI;
const TOP = miller(82);
const ROWS = Math.round((TOP - miller(-21)) / CELL);
/** Metres of the game, as in shared/src/lands.ts. */
const place = (lon, lat) => [(lon - 104) * 60, (miller(33) - miller(lat)) * 60];
/** The first lands keep their own waters: the glen with the cliffs behind it, and the sanctuary with its river valley. */
const first = (lon, lat) => {
  const [x, z] = place(lon, lat);
  return Math.hypot(x, z) < 150 || (z < -80 && z > -560 && x > -430 && x < 480 && !(x > 385 && z > -190))
    || (x < -2170 && z < -1390)
    || (x > 770 && x < 1690 && z > -1550 && z < -978) || Math.hypot(x - 1230, z + 885) < 320;
};

// Heights: one value every two cells, in metres.
const SIZE = 16 * 256;
const cache = new Map();
const tile = async (a, b) => {
  const key = `${a}_${b}`;
  if (!cache.has(key)) cache.set(key, await sharp(join(tiles, `${key}.png`)).removeAlpha().raw().toBuffer());
  return cache.get(key);
};
const column = (lon) => ((lon + 180) / 360) * SIZE;
const line = (m) => ((1 - Math.asinh(Math.tan((Math.atan(Math.exp((m * Math.PI) / 180 / 1.25)) - Math.PI / 4) / 0.4)) / Math.PI) / 2) * SIZE;
const [wide, tall, side] = [Math.ceil(COLS / 2), Math.ceil(ROWS / 2), CELL * 2];
const heights = [];
for (let j = 0; j < tall; j++) for (let i = 0; i < wide; i++) {
  const [x0, x1] = [column(WEST + i * side), column(WEST + (i + 1) * side)].map(Math.round);
  const [y0, y1] = [line(TOP - j * side), line(TOP - (j + 1) * side)].map(Math.round);
  let [sum, n] = [0, 0];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const px = await tile(Math.floor(x / 256), Math.floor(y / 256));
    const k = ((y % 256) * 256 + (x % 256)) * 3;
    sum += px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768;
    n++;
  }
  heights.push(sum / n);
}
const height = (lon, lat) => heights[Math.floor((TOP - miller(lat)) / side) * wide + Math.floor((lon - WEST) / side)] ?? 0;

/** Fills the rings of polygons into the grid. */
const grid = new Uint8Array(COLS * ROWS);
function fill(polygons, value) {
  const rows = Array.from({ length: ROWS }, () => []);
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
  rows.forEach((cuts, r) => {
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) for (let c = Math.max(0, Math.ceil(cuts[i] - 0.5)); c < COLS && c + 0.5 < cuts[i + 1]; c++) grid[r * COLS + c] = value;
  });
}
const polygons = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
const land = feature(topo, topo.objects.land);
fill((land.features ?? [land]).flatMap((f) => polygons(f.geometry)), 1);

// Lakes. All water of the game lies at one level, so those high up in Tibet and the Altai are left out.
const lakes = (await shapes('lakes')).filter((f) => {
  const ring = polygons(f.geometry)[0][0];
  return !/Res/.test(f.properties.name ?? '') && ring.every(([lon, lat]) => lon > WEST && lon < WEST + COLS * CELL && lat > -21 && height(lon, lat) < 1500 && !first(lon, lat));
});
for (const f of lakes) fill(polygons(f.geometry), 0);

// Rivers, up to where they come down from the high country.
const rivers = [];
for (const f of await shapes('rivers_lake_centerlines')) {
  for (const course of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates) {
    let run = [];
    const end = () => {
      if (run.length > 1) rivers.push({ half: f.properties.scalerank <= 3 ? 6.5 : f.properties.scalerank <= 5 ? 5 : 4, name: f.properties.name, run });
      run = [];
    };
    for (const [lon, lat] of course) {
      if (lat < -11.5 || lon < WEST + 8 || lon > WEST + COLS * CELL - 1 || lat > 80 || height(lon, lat) > 1500 || first(lon, lat)) end();
      else if (!run.length || Math.hypot(lon - run.at(-1)[0], lat - run.at(-1)[1]) > 0.22) run.push([lon, lat]);
    }
    if (course.length && run.length) run.push(course.at(-1));
    end();
  }
}
console.log([...new Set(rivers.map((r) => r.name))].join(', '));
console.log('lakes:', lakes.map((f) => f.properties.name).join(', '));

// Climates: one kind every two cells. Seas take over the climate of the nearest coast.
const KINDS = { temperate: 0, desert: 1, steppe: 2, savanna: 3, jungle: 4, taiga: 5, alpine: 6 };
const KIND = [, 'jungle', 'jungle', 'savanna', 'savanna', 'savanna', 'steppe', 'desert', 'desert', ...Array(9).fill('temperate'),
  'temperate', 'temperate', 'taiga', 'taiga', 'temperate', 'temperate', 'taiga', 'taiga', 'temperate', 'temperate', 'taiga', 'taiga', 'alpine', 'alpine'];
const zones = sharp(koeppen, { limitInputPixels: false });
const { width, height: high } = await zones.metadata();
const px = await zones.toColourspace('b-w').raw().toBuffer();
const wide8 = px.length / (width * high);
let kinds = new Int8Array(wide * tall).fill(-1);
const latitude = (m) => ((Math.atan(Math.exp((m * Math.PI) / 180 / 1.25)) - Math.PI / 4) / 0.4) * (180 / Math.PI);
for (let j = 0; j < tall; j++) for (let i = 0; i < wide; i++) {
  const votes = new Map();
  const [y0, y1] = [90 - latitude(TOP - j * side), 90 - latitude(TOP - (j + 1) * side)].map((v) => Math.round((v * high) / 180));
  const [x0, x1] = [WEST + i * side, WEST + (i + 1) * side].map((v) => Math.round(((v + 180) * width) / 360));
  for (let y = y0; y < Math.max(y1, y0 + 1); y++) for (let x = x0; x < x1; x++) {
    const kind = KIND[px[(y * width + (x % width)) * wide8]];
    if (kind) votes.set(kind, (votes.get(kind) ?? 0) + 1);
  }
  const best = [...votes].sort((a, b) => b[1] - a[1])[0];
  if (best) kinds[j * wide + i] = KINDS[best[0]];
}
while (kinds.includes(-1)) {
  const next = kinds.slice();
  for (let i = 0; i < kinds.length; i++) if (kinds[i] < 0) {
    next[i] = Math.max(i % wide ? kinds[i - 1] : -1, (i + 1) % wide ? kinds[i + 1] : -1, kinds[i - wide] ?? -1, kinds[i + wide] ?? -1);
  }
  kinds = next;
}
const climate = Array.from({ length: tall }, (_, j) => {
  const runs = [];
  for (const k of kinds.subarray(j * wide, (j + 1) * wide)) {
    if (runs.at(-1)?.[0] === k) runs.at(-1)[1]++;
    else runs.push([k, 1]);
  }
  return runs.map(([k, n]) => k + n.toString(36)).join(' ');
}).join(',');

// Every row as the lengths of its runs, water first.
const text = Array.from({ length: ROWS }, (_, r) => {
  const runs = [];
  let [on, n] = [0, 0];
  for (const v of grid.subarray(r * COLS, (r + 1) * COLS)) {
    if (v !== on) { runs.push(n); [on, n] = [v, 0]; }
    n++;
  }
  return runs.map((v) => v.toString(36)).join(' ');
}).join(',');
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const relief = heights.map((h) => {
  const v = Math.max(0, Math.min(4095, Math.round((h + 8000) / 4)));
  return DIGITS[v >> 6] + DIGITS[v & 63];
}).join('');
const courses = rivers.map(({ half, run }) => [half, ...run.flat().map((v) => +v.toFixed(2))].join(' ')).join(',');
writeFileSync(new URL('../shared/src/earth.ts', import.meta.url), `/** Asia, drawn by tools/earth.mjs from Natural Earth (public domain), the Terrain Tiles on AWS (USGS, NASA, NOAA) and the Koeppen-Geiger climates of Rubel et al. (2017). */
export const EARTH = { west: ${WEST}, top: ${TOP.toFixed(4)}, cell: ${CELL}, cols: ${COLS}, rows: ${ROWS} } as const;
/** Every row from north to south as the lengths of its runs in base 36, water first; the last run is left out. */
export const EARTH_ROWS = '${text}';
/** Rivers: half their width in metres, then longitude and latitude in turn. */
export const EARTH_RIVERS = '${courses}';
/** Mean height every two cells, in steps of 4 m from 8000 m below the sea, as two digits in base 64 (${DIGITS}). */
export const EARTH_HEIGHTS = '${relief}';
/** The climate every two cells: rows of runs, each a digit (${Object.keys(KINDS).join(', ')}) and a length in base 36. */
export const EARTH_CLIMATE = '${climate}';
`);
console.log(`${COLS} x ${ROWS}; coast ${text.length >> 10} KB, ${rivers.length} rivers ${courses.length >> 10} KB, heights ${relief.length >> 10} KB, climates ${climate.length >> 10} KB`);
