// Lets mountains rise and rain wear them down, and writes the land that results to shared/src/relief-data.ts.
//   node --experimental-transform-types --import ./tools/resolve.mjs tools/land.ts [preview.png]
// From large to small: the continent and its heights (the chart of the Earth), ranges folded onto them (ridged noise in
// bent space), rivers that cut valleys back into the ranges (stream power over the area each place drains), slopes that
// slide where they are too steep, glaciers and lakes. Streams are then read off the drainage; nobody draws them.
import { writeFileSync } from 'node:fs';
import sharp from 'sharp';
import {
  BOREAL, INFERNO, LAND, OASES, WATER_Y, WORLD_SEED, clamp, climateAt, elevationAt, fbm, geo, inWorld, heightAt, intoSite, lerp, noise, ridged, shoreAt, smoothstep, wildness,
} from '@reincarnate/shared';
import { EARTH_RIVERS } from '../shared/src/earth.ts';

type Point = readonly [number, number];
const S = WORLD_SEED + 4000;
const { west, north, cell, cols, rows } = LAND;
const N = cols * rows;
const X = (i: number, step = 1) => west + ((i % (cols / step)) + 0.5) * cell * step;
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s  ${s}`);

/** Great waters that keep the courses they have on the Earth, or that the first lands count on; all lie at one level. Half width, then the way. */
const guides: { half: number; line: Point[]; lake?: boolean }[] = [];
const g = (half: number, line: Point[], lake = false) => guides.push({ half, line, lake });
/** A way given by a few points, led through them in bends of every size. */
const winding = (line: Point[]): Point[] => {
  let way = line;
  for (let r = 0, size = 0.2; r < 4; r++, size *= 0.8) way = way.flatMap((a, i) => {
    const b = way[i + 1];
    if (!b) return [a];
    const off = noise((a[0] + b[0]) * 0.037, (a[1] + b[1]) * 0.037, S + 60 + r) * size * 1.5;
    return [a, [(a[0] + b[0]) / 2 - (b[1] - a[1]) * off, (a[1] + b[1]) / 2 + (b[0] - a[0]) * off] as Point];
  });
  return way;
};
g(13, [[1067, -1675], [1060, -1695], [1058, -1712]]);
g(9, [[860, -1173], [820, -1160], geo(116.9, 49.9)]);
g(6, [geo(116.9, 49.9), geo(114.6, 50.7), geo(112.3, 49.7)]);
g(11, [[1720, -1250], [1755, -1225], [1790, -1160], geo(135.1, 48.5)]);
g(20, [[-1745, -1556], [-1790, -1596], [-1812, -1632]], true);
g(17, [[-1262, -1890], [-1290, -1926], [-1282, -1968]], true);
// Trunks of the ice land.
g(9, winding([[2110, -2250], [2040, -2190], [1950, -2150], [1880, -2085], [1790, -2060], [1700, -1995], [1600, -1975], [1480, -1935], [1380, -1905], [1270, -1870], [1160, -1842], [1066, -1790]]));
g(13, winding([[1085, -2105], [1030, -2030], [1018, -1950], [1010, -1870], [1066, -1790], [1058, -1705]]));
g(9, winding([[560, -2195], [455, -2145], [370, -2130], [285, -2085], [190, -2060], [100, -2015], [0, -2000], [-90, -1950]]));
g(13, winding([[2585, -2235], [2618, -2160], [2600, -2095], [2640, -2030], [2625, -1940]]));
g(16, [[2167, -1364], [2183, -1410], [2172, -1460], [2188, -1520], [2165, -1580], [2135, -1660]]);
for (const course of EARTH_RIVERS.split(',')) {
  const [half, ...at] = course.split(' ').map(Number);
  const line: Point[] = [];
  let run: Point[] = [];
  for (let i = 0; i < at.length; i += 2) line.push(geo(at[i]!, at[i + 1]!));
  for (const p of line) {
    const c = climateAt(...p);
    if (c.demon + c.ice > 0.02 || (p[0] > 1600 && p[1] < -1360) || (p[1] < -1620 && p[0] > -60)) { if (run.length > 1) g(half! * 1.3, run); run = []; } else run.push(p);
  }
  if (run.length > 1) g(half! * 1.3, run);
}

/** Fields of the finest grid. */
const env = new Float32Array(N), held = new Uint8Array(N), rain = new Float32Array(N), hard = new Float32Array(N), talus = new Float32Array(N), soft = new Float32Array(N);
const cold = new Float32Array(N), hot = new Float32Array(N), still = new Float32Array(N).fill(NaN);
/** Mountains of the demon land: two chains, and the burnt out craters in them. */
const CHAINS: readonly Point[][] = [
  [[-3500, -1840], [-3180, -1900], [-2920, -1870], [-2680, -1960], [-2440, -1930], [-2230, -2030], [-2010, -2000]],
  [[-3300, -2660], [-2960, -2500], [-2700, -2490], [-2420, -2400], [-2150, -2460], [-1900, -2420], [-1640, -2480]],
  [[-2700, -1960], [-2640, -1790], [-2490, -1680], [-2330, -1640]],
  [[-2420, -2400], [-2330, -2240], [-2390, -2130]],
];
const CRATERS = [[-2700, -1950, 62, 205], [-2405, -2390, 54, 190], [-3010, -2490, 48, 170], [-2160, -2020, 38, 150]] as const;
/** Ranges of the ice land. */
const ALPS: readonly Point[][] = [
  [[250, -2420], [470, -2330], [700, -2300], [900, -2360], [1160, -2340], [1400, -2230], [1600, -2260], [1850, -2330], [2130, -2370], [2420, -2390]],
  [[620, -2040], [760, -2100], [900, -2080]], [[1180, -2050], [1330, -2090], [1500, -2070]], [[2200, -2130], [2330, -2050], [2450, -1960]],
  [[1480, -1790], [1700, -1820], [1900, -1700], [2040, -1540]],
];
const near = (line: readonly Point[], x: number, z: number): number => {
  let best = 1e9;
  for (let i = 0; i < line.length - 1; i++) {
    const [[ax, az], [bx, bz]] = [line[i]!, line[i + 1]!];
    const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)));
  }
  return best;
};
const Z = (i: number) => north + (Math.floor(i / cols) + 0.5) * cell;
for (let i = 0; i < N; i++) {
  const [x, z] = [X(i), Z(i)];
  const { inland } = shoreAt(x, z);
  if (inland < 0) { held[i] = 1; env[i] = WATER_Y; continue; }
  const wild = wildness(x, z);
  if (wild < 0.4) { held[i] = 2; env[i] = Math.max(WATER_Y, heightAt(x, z)); rain[i] = 1; continue; }
  const c = climateAt(x, z);
  const wx = x + noise(x / 420, z / 420, S) * 170 + noise(x / 150, z / 150, S + 1) * 42;
  const wz = z + noise(x / 420, z / 420, S + 2) * 170 + noise(x / 150, z / 150, S + 3) * 42;
  let [e, d] = [0, 0];
  // The mean slope of the country around tells ranges from plains.
  for (const [dx, dz, w] of [[0, 0, 2], [70, 0, 1], [-70, 0, 1], [0, 70, 1], [0, -70, 1]] as const) {
    const l = elevationAt(x + dx, z + dz);
    e += Math.max(0, l.y) * w / 6;
    d += l.slope * w / 6;
  }
  const steep = smoothstep(0.03, 0.42, d * 0.03);
  const high = e * 0.03;
  const might = clamp(steep * (0.35 + high / 110) + smoothstep(50, 130, high) * 0.18, 0, 1.15);
  // Folds lie in long parallel crests, with finer ones across them.
  const fold = ridged(wx / 520, wz / 400, 2, S + 10) ** 1.1;
  const rib = ridged(wx / 190, wz / 190, 3, S + 14);
  let h = 5 + high + might * (fold * 120 + rib * 70 - 26) + (fbm(wx / 240, wz / 240, 4, S + 20) + 0.3) * 24 * (1 - might);
  let [k, t, o] = [1, 0.82, 0.05 + (1 - might) * 0.16];
  let wet = 1 - c.desert * 0.93 - c.steppe * 0.62 - c.savanna * 0.42 + c.jungle * 0.4 - c.taiga * 0.15 - c.alpine * 0.3;
  // Snow on the heights feeds rivers that cross dry country.
  wet += smoothstep(75, 130, high) * 0.7;
  if (c.ice > 0) {
    const ridge = Math.exp(-((Math.min(...ALPS.map((l) => near(l, wx, wz))) / 190) ** 2));
    h = lerp(h, 9 + smoothstep(0, 300, inland) * 18 + ridge * (24 + fold * 150 + rib * 95) + rib * 26, c.ice);
    [k, t, o] = [lerp(k, 0.9, c.ice), lerp(t, 1.05, c.ice), lerp(o, 0.05, c.ice)];
    wet = lerp(wet, 0.62, c.ice);
    cold[i] = c.ice;
  }
  const near0 = Math.hypot(x - INFERNO.x, z - INFERNO.z);
  if (c.demon > 0) {
    const ridge = Math.exp(-((Math.min(...CHAINS.map((l) => near(l, wx, wz))) / 160) ** 2));
    let m = 30 + ridge * (34 + fold * 175 + rib * 130) + rib * rib * 14 + smoothstep(0.1, 0.34, noise(wx / 260, wz / 260, S + 30)) * 24;
    for (const [cx, cz, r, top] of CRATERS) {
      const q = Math.hypot(x - cx, z - cz) * (1 + noise(x / 60, z / 60, S + 31) * 0.16);
      if (q < r * 5) m = Math.max(m, lerp(m, top * (1 - 0.16 * smoothstep(0, r, q)), Math.exp(-((Math.max(0, q - r) / (r * 1.55)) ** 1.25))));
    }
    // The dead city stands on a plain.
    m = lerp(33, m, smoothstep(190, 330, near0));
    h = lerp(h, m, smoothstep(0, 0.9, c.demon));
    [k, t, o] = [lerp(k, 0.62, c.demon), lerp(t, 1.5, c.demon), lerp(o, 0.02, c.demon)];
    wet = lerp(wet, 0.5, c.demon);
    hot[i] = c.demon;
  }
  env[i] = Math.max(1.6, lerp(1.6, h, smoothstep(-14, 58, inland)));
  rain[i] = Math.max(0.03, wet);
  [hard[i], talus[i], soft[i]] = [k, t, o];
}
// Beds of the great waters: held just above the sea, rising a hair along the way so that water knows where to go.
const bed = new Uint8Array(N);
const mouths: number[] = [];
const at = (x: number, z: number) => clamp(Math.floor((z - north) / cell), 0, rows - 1) * cols + clamp(Math.floor((x - west) / cell), 0, cols - 1);
for (const { line, lake } of guides) {
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i]!, line[i + 1]!];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (cell * 0.5));
    for (let k = 0; k <= n; k++) {
      const [x, z] = [lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)];
      if (x > west && z > north && x < west + cols * cell && z < north + rows * cell) bed[at(x, z)] = 1;
    }
  }
  if (lake) for (const p of line) mouths.push(at(...p));
}
// Water holes of the dry lands lie at the bottom of their own basins.
for (const [lon, lat] of OASES) { const k = at(...geo(lon, lat)); bed[k] = 1; mouths.push(k); }
const off8 = [-cols - 1, -cols, -cols + 1, -1, 1, cols - 1, cols, cols + 1];
{
  const seen = new Uint8Array(N);
  let front: number[] = [...mouths];
  for (let i = 0; i < N; i++) if (bed[i] && (held[i] === 1 || (held[i] === 2 && env[i]! <= WATER_Y))) front.push(i);
  // Courses that end inland sink away at their lowest end.
  const spread = (from: number[]) => {
    let d = 0;
    while (from.length) {
      const next: number[] = [];
      for (const i of from) {
        if (seen[i]) continue;
        seen[i] = 1;
        if (held[i] !== 1) { held[i] = 3; env[i] = WATER_Y + 0.02 + d * 0.0006; }
        for (const o of off8) if (bed[i + o] && !seen[i + o]) next.push(i + o);
      }
      from = next;
      d++;
    }
  };
  spread(front);
  for (const { line } of guides) { const i = at(...line[line.length - 1]!); if (!seen[i] && bed[i]) { mouths.push(i); spread([i]); } }
}
log('the lie of the land');

/** One grid of the simulation; coarser ones hold the same country in larger cells. */
interface Sheet { w: number; h: number; dx: number; z: Float32Array; env: Float32Array; held: Uint8Array; rain: Float32Array; hard: Float32Array; talus: Float32Array; soft: Float32Array; sink: Uint8Array }
function sheet(f: number, from?: Sheet): Sheet {
  const [w, h] = [Math.floor(cols / f), Math.floor(rows / f)];
  const mean = (a: Float32Array) => {
    const out = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let s = 0;
      for (let v = 0; v < f; v++) for (let u = 0; u < f; u++) s += a[(j * f + v) * cols + i * f + u]!;
      out[j * w + i] = s / (f * f);
    }
    return out;
  };
  const s: Sheet = { w, h, dx: cell * f, z: new Float32Array(w * h), env: mean(env), held: new Uint8Array(w * h), rain: mean(rain), hard: mean(hard), talus: mean(talus), soft: mean(soft), sink: new Uint8Array(w * h) };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i;
    let [sea, fix, river, low] = [0, 0, 0, 1e9];
    for (let v = 0; v < f; v++) for (let u = 0; u < f; u++) {
      const q = (j * f + v) * cols + i * f + u;
      if (held[q] === 1) sea++; else if (held[q] === 2) fix++; else if (held[q] === 3) { river++; low = Math.min(low, env[q]!); }
    }
    if (river) { s.held[k] = 3; s.env[k] = low; } else if (sea * 2 >= f * f) { s.held[k] = 1; s.env[k] = WATER_Y; } else if (fix * 2 >= f * f) s.held[k] = 2;
    if (s.held[k] === 1 || (s.held[k] === 2 && s.env[k]! <= WATER_Y + 0.3)) s.sink[k] = 1;
    if (i === 0 || j === 0 || i === w - 1 || j === h - 1) s.sink[k] = 1;
    s.z[k] = s.held[k] ? s.env[k]! : from ? sample(from, i, j, s.dx) : Math.max(WATER_Y + 0.5, s.env[k]! * 0.16 + hashy(k) * 9 + fbm(i / 5, j / 5, 3, S + 50) * 14);
  }
  for (const m of mouths) s.sink[Math.min(h - 1, Math.floor(Math.floor(m / cols) / f)) * w + Math.min(w - 1, Math.floor((m % cols) / f))] = 1;
  return s;
}
const hashy = (k: number) => { const v = Math.imul(k ^ 0x5bd1e995, 0x27d4eb2d); return ((v ^ (v >>> 15)) >>> 0) / 4294967296; };
function sample(s: Sheet, i: number, j: number, dx: number): number {
  const [gx, gz] = [clamp(((i + 0.5) * dx) / s.dx - 0.5, 0, s.w - 1.001), clamp(((j + 0.5) * dx) / s.dx - 0.5, 0, s.h - 1.001)];
  const [a, b, u, v] = [Math.floor(gx), Math.floor(gz), gx % 1, gz % 1];
  const k = b * s.w + a;
  return (s.z[k]! * (1 - u) + s.z[k + 1]! * u) * (1 - v) + (s.z[k + s.w]! * (1 - u) + s.z[k + s.w + 1]! * u) * v;
}
/** Where the water of every cell goes, cells in order from the sea up, and how much passes (square metres of rain). Hollows fill up and spill over. */
function drain(s: Sheet, out?: { full: Float32Array }): { order: Int32Array; to: Int32Array; flow: Float32Array } {
  const { w, h, z } = s;
  const n = w * h;
  const full = new Float32Array(n);
  const done = new Uint8Array(n);
  const to = new Int32Array(n).fill(-1);
  const order = new Int32Array(n);
  const heap = new Int32Array(n + 1);
  let size = 0;
  const push = (i: number) => {
    let k = size++;
    while (k > 0) { const p = (k - 1) >> 1; if (full[heap[p]!]! <= full[i]!) break; heap[k] = heap[p]!; k = p; }
    heap[k] = i;
  };
  const pop = (): number => {
    const top = heap[0]!;
    const last = heap[--size]!;
    let k = 0;
    for (;;) {
      let c = k * 2 + 1;
      if (c >= size) break;
      if (c + 1 < size && full[heap[c + 1]!]! < full[heap[c]!]!) c++;
      if (full[heap[c]!]! >= full[last]!) break;
      heap[k] = heap[c]!;
      k = c;
    }
    heap[k] = last;
    return top;
  };
  for (let i = 0; i < n; i++) if (s.sink[i]) { full[i] = z[i]!; done[i] = 1; push(i); }
  let count = 0;
  const near8 = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1];
  const far8 = [Math.SQRT2, 1, Math.SQRT2, 1, 1, Math.SQRT2, 1, Math.SQRT2];
  while (size) {
    const i = pop();
    order[count++] = i;
    if (!s.sink[i]) {
      // Steepest way down; a little chance keeps rivers off the lines of the grid.
      let best = 0;
      for (let k = 0; k < 8; k++) {
        const j = i + near8[k]!;
        if (!done[j] || full[j]! >= full[i]!) continue;
        const drop = ((full[i]! - full[j]!) / far8[k]!) * (0.72 + 0.56 * hashy(i * 8 + k));
        if (drop > best) { best = drop; to[i] = j; }
      }
    }
    const [cx, cy] = [i % w, Math.floor(i / w)];
    for (let k = 0; k < 8; k++) {
      const j = i + near8[k]!;
      if ((cx === 0 && (k === 0 || k === 3 || k === 5)) || (cx === w - 1 && (k === 2 || k === 4 || k === 7)) || (cy === 0 && k < 3) || (cy === h - 1 && k > 4) || done[j]) continue;
      done[j] = 1;
      full[j] = Math.max(z[j]!, full[i]! + 1e-4 + full[i]! * 1e-7);
      push(j);
    }
  }
  const flow = new Float32Array(n);
  for (let k = count - 1; k >= 0; k--) {
    const i = order[k]!;
    flow[i] += s.rain[i]! * s.dx * s.dx;
    if (to[i]! >= 0) flow[to[i]!] += flow[i]!;
  }
  if (out) out.full = full;
  return { order, to, flow };
}
/** Land rises towards what the forces below would make of it while rivers cut it down and steep slopes slide. */
function wear(s: Sheet, steps: number): void {
  const { w, h, z, dx } = s;
  const n = w * h;
  const RISE = 0.02;
  const CUT = 0.1;
  const next = new Float32Array(n);
  for (let step = 0; step < steps; step++) {
    const { order, to, flow } = drain(s);
    for (let k = 0; k < n; k++) {
      const i = order[k]!;
      const r = to[i]!;
      if (s.held[i] || r < 0) continue;
      const span = (Math.abs(r - i) === 1 || Math.abs(r - i) === w ? 1 : Math.SQRT2) * dx;
      const f = (CUT * s.hard[i]! * Math.sqrt(flow[i]!)) / span;
      z[i] = (z[i]! + RISE * (s.env[i]! * 1.34 - z[i]!) + f * Math.min(z[r]!, z[i]!)) / (1 + f);
    }
    // Scree: whatever is steeper than it can stand comes down, and soil creeps.
    for (let pass = 0; pass < 2; pass++) {
      next.set(z);
      for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
        const k = j * w + i;
        if (s.held[k]) continue;
        let move = 0;
        for (const o of [-1, 1, -w, w]) {
          const d = z[k + o]! - z[k]!;
          const most = (s.talus[k]! || 1) * dx;
          move += d * s.soft[k]! * 0.16 * Math.min(1, 16 / dx);
          if (d > most) move += (d - most) * 0.2; else if (d < -most) move += (d + most) * 0.2;
        }
        next[k] = z[k]! + move;
      }
      z.set(next);
    }
  }
}
let s = sheet(4);
wear(s, 260);
log('ranges and watersheds');
s = sheet(2, s);
wear(s, 60);
log('valleys');
s = sheet(1, s);
wear(s, 26);
log('gullies');

const z = s.z;
const { order, to, flow } = drain(s);
/** A droplet takes soil where it runs fast and leaves it where it slows: fans at the feet of the mountains, flats in the valleys. */
{
  let seed = 7;
  const rnd = () => hashy((seed = (seed + 0x9e3779b) | 0));
  for (let n = 0; n < 520000; n++) {
    let [x, y] = [2 + rnd() * (cols - 5), 2 + rnd() * (rows - 5)];
    const start = Math.floor(y) * cols + Math.floor(x);
    if (held[start] || rnd() > rain[start]! + 0.1) continue;
    let [vx, vy, v, water, load] = [0, 0, 1, 1, 0];
    for (let step = 0; step < 44; step++) {
      const [i, j] = [Math.floor(x), Math.floor(y)];
      const k = j * cols + i;
      const [u, w] = [x - i, y - j];
      const [a, b, c, d] = [z[k]!, z[k + 1]!, z[k + cols]!, z[k + cols + 1]!];
      const [gx, gy] = [(b - a) * (1 - w) + (d - c) * w, (c - a) * (1 - u) + (d - b) * u];
      vx = vx * 0.12 - gx * 0.88;
      vy = vy * 0.12 - gy * 0.88;
      const len = Math.hypot(vx, vy);
      if (len < 1e-5) break;
      x += vx / len;
      y += vy / len;
      if (x < 2 || y < 2 || x > cols - 3 || y > rows - 3) break;
      const [i2, j2] = [Math.floor(x), Math.floor(y)];
      const k2 = j2 * cols + i2;
      const here = a * (1 - u) * (1 - w) + b * u * (1 - w) + c * (1 - u) * w + d * u * w;
      const there = z[k2]! * (1 - x + i2) * (1 - y + j2) + z[k2 + 1]! * (x - i2) * (1 - y + j2) + z[k2 + cols]! * (1 - x + i2) * (y - j2) + z[k2 + cols + 1]! * (x - i2) * (y - j2);
      const fall = there - here;
      const most = Math.max(-fall / cell, 0.008) * v * water * 2.6;
      let give = fall > 0 ? Math.min(fall, load) : load > most ? (load - most) * 0.14 : -Math.min((most - load) * 0.1 * (hard[k]! || 0), -fall * 0.5);
      if (held[k] || held[k2]) give = 0;
      load -= give;
      for (const [q, m] of [[k, (1 - u) * (1 - w)], [k + 1, u * (1 - w)], [k + cols, (1 - u) * w], [k + cols + 1, u * w]] as const) if (!held[q]) z[q] = z[q]! + give * m;
      if (held[k2] === 1 || held[k2] === 3) break;
      v = Math.min(4, Math.sqrt(Math.max(0.05, v * v - fall * 0.25)));
      water *= 0.975;
    }
  }
}
log('rain');
{ let top = 0; for (let k = 0; k < N; k++) if (!held[k]) top = Math.max(top, z[k]!); log(`highest ${top.toFixed(0)} m`); }

// Ground that the old builders chose: a plain for the dead city, a shoulder of the mountain for the palace of the ice and low land before its stair.
for (let k = 0; k < N; k++) {
  const [x, y] = [X(k), Z(k)];
  if (held[k]) continue;
  const city = Math.hypot(x - INFERNO.x, y - INFERNO.z) + noise(x / 60, y / 60, S + 45) * 30;
  if (city < 260) z[k] = lerp(33 + noise(x / 50, y / 50, S + 46) * 1.2, z[k]!, smoothstep(165, 260, city));
  const [u, v] = intoSite(BOREAL, x, y);
  const site = Math.hypot(Math.max(0, Math.abs(u) - 50), v < 60 ? Math.max(0, -20 - v) * 1.6 : Math.max(0, v - 165)) + noise(x / 50, y / 50, S + 47) * 16;
  if (site < 130) z[k] = lerp(lerp(39, 4.2 + Math.abs(u) * 0.03, smoothstep(40, 96, v)), z[k]!, smoothstep(20, 130, site));
}

// Craters: a bowl under the rim, with a lake of lava.
/** Level waters above the sea: x, z, radius, level, kind (0 water, 1 ice, 2 lava). */
const pools: [number, number, number, number, number][] = [];
for (const [cx, cz, r] of CRATERS) {
  let [rim, n] = [0, 0];
  for (let a = 0; a < 6.28; a += 0.2) { rim += z[at(cx + Math.cos(a) * r, cz + Math.sin(a) * r)]!; n++; }
  rim /= n;
  rim = Math.max(rim, 34 + r * 2.5);
  // The mountain it crowns: flanks that ash built up and rain furrowed.
  const reach = r * 4.4;
  for (let j = -Math.ceil(reach / cell); j <= reach / cell; j++) for (let i = -Math.ceil(reach / cell); i <= reach / cell; i++) {
    const k = at(cx + i * cell, cz + j * cell);
    const [x, y] = [X(k), Z(k)];
    const q = Math.hypot(x - cx, y - cz) * (1 + noise(x / 70, y / 70, S + 34) * 0.2);
    if (q > reach || held[k]) continue;
    const a = Math.atan2(y - cz, x - cx);
    const furrow = Math.abs(noise(a * 5.2 + noise(x / 60, y / 60, S + 35), 3, S + 36)) + Math.abs(noise(a * 11, q / 70, S + 37)) * 0.5;
    const flank = 30 + (rim - 30) * Math.exp(-Math.max(0, q - r) / (r * 1.25)) - (1 - Math.min(1, furrow * 2.2)) * 11 * smoothstep(r, r * 1.6, q);
    if (q > r * 0.9) z[k] = Math.max(z[k]!, lerp(flank, z[k]!, smoothstep(reach * 0.7, reach, q)));
  }
  const y = rim - r * 0.55;
  pools.push([cx, cz, r * 0.42, y, 2]);
  for (let j = -14; j <= 14; j++) for (let i = -14; i <= 14; i++) {
    const k = at(cx + i * cell, cz + j * cell);
    const q = Math.hypot(X(k) - cx, Z(k) - cz) * (1 + noise(X(k) / 45, Z(k) / 45, S + 33) * 0.14);
    if (q < r * 1.25) z[k] = lerp(y - 0.5, lerp(rim, z[k]!, 0.55), smoothstep(r * 0.4, r, q) ** 1.5);
  }
}

/** Glaciers lie in the high valleys of the ice land: a tongue with a crown, as broad as its feeding ground is large. */
const ice = new Float32Array(N);
const thick = new Float32Array(N);
for (let k = 0; k < N; k++) {
  if (cold[k]! < 0.8 || held[k] || flow[k]! < 9000 || z[k]! < 13) continue;
  const wide = Math.min(46, 12 + Math.sqrt(flow[k]!) * 0.075) * smoothstep(13, 24, z[k]!);
  const r = Math.ceil(wide / cell);
  for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) {
    const q = k + v * cols + u;
    const d = Math.hypot(u, v) * cell / Math.max(1, wide);
    if (d >= 1 || held[q]) continue;
    const top = z[k]! + wide * 0.2 * (1 - d * d) + wide * 0.02;
    if (top > thick[q]!) thick[q] = top;
    ice[q] = Math.max(ice[q]!, 1 - d ** 3);
  }
}
for (let k = 0; k < N; k++) if (thick[k]! > 0 && thick[k]! > z[k]!) z[k] = thick[k]!; else ice[k] = ice[k]! * 0.35;

// Streams: where enough water comes together. Lava takes the same ways down in the demon land.
const runs = (k: number) => !held[k] && flow[k]! > 15000 && (hot[k]! > 0.55 || hot[k]! < 0.02) && !(cold[k]! > 0.7 && (ice[k]! > 0.4));
const upper = new Int32Array(N).fill(-1);
const ends: number[] = [];
for (let n = N - 1; n >= 0; n--) {
  const i = order[n]!;
  if (!runs(i)) continue;
  const r = to[i]!;
  if (r >= 0 && runs(r)) { const u = upper[r]!; if (u < 0 || flow[i]! > flow[u]!) { if (u >= 0) ends.push(u); upper[r] = i; } else ends.push(i); } else ends.push(i);
}
type Course = { lava: boolean; pts: [number, number, number, number][] };
const courses: Course[] = [];
const halfOf = (q: number) => 0.35 + 0.0052 * Math.sqrt(q);
for (const end of ends) {
  const cells: number[] = [];
  for (let i = end; i >= 0; i = upper[i]!) cells.push(i);
  cells.reverse();
  if (cells.length < 9) continue;
  const lava = hot[cells[cells.length >> 1]!]! > 0.5;
  const last = to[end]!;
  // What would end at the edge of the first lands or dry up before the burnt country is not worth a bed.
  if (!lava && last >= 0 && (held[last] === 2 || (!held[last] && hot[last]! >= 0.02))) continue;
  if (last >= 0 && hot[end]! < 0.02) cells.push(last);
  let way = cells.map((k) => [X(k), Z(k), z[k]!, lava ? 2.8 + 0.008 * Math.sqrt(flow[k]!) : halfOf(flow[k]!)] as [number, number, number, number]);
  // Never uphill, and no corners left from the grid.
  for (let i = 1; i < way.length; i++) way[i]![2] = Math.min(way[i]![2], way[i - 1]![2]);
  for (let r = 0; r < 5; r++) way = way.map((p, i) => (i === 0 || i === way.length - 1 ? p : ([0, 1, 2, 3].map((n) => (way[i - 1]![n]! + way[i]![n]! * 2 + way[i + 1]![n]!) / 4) as typeof p)));
  // Where the ground is flat, water swings from side to side.
  let run = 0;
  const bent = way.map((p, i) => {
    const [a, b] = [way[Math.max(0, i - 3)]!, way[Math.min(way.length - 1, i + 3)]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    if (i) run += Math.hypot(p[0] - way[i - 1]![0], p[1] - way[i - 1]![1]);
    const flat = smoothstep(0.09, 0.015, (a[2] - b[2]) / len) * smoothstep(0, 60, run) * smoothstep(0, 6, way.length - 1 - i);
    const swing = Math.sin(run / (13 + p[3] * 4) + noise(run / 90, end % 97, S + 40) * 2.5) * Math.min(15, 4 + p[3] * 3) * flat;
    return [p[0] - ((b[1] - a[1]) / len) * swing, p[1] + ((b[0] - a[0]) / len) * swing, p[2], p[3]] as typeof p;
  });
  courses.push({ lava, pts: bent.filter((_, i) => i % 2 === 0 || i === bent.length - 1) });
}
// The great waters keep their courses; what flows in them tells how wide they are.
for (const { half, line: l, lake } of guides) {
  let way = l.map(([x, y]) => [x, y] as [number, number]);
  for (let r = 0; r < 2; r++) way = way.flatMap((p, i) => (i === way.length - 1 ? [p] : i === 0 ? [p, [lerp(p[0], way[1]![0], 0.75), lerp(p[1], way[1]![1], 0.75)] as [number, number]] : [[lerp(p[0], way[i + 1]![0], 0.25), lerp(p[1], way[i + 1]![1], 0.25)] as [number, number], [lerp(p[0], way[i + 1]![0], 0.75), lerp(p[1], way[i + 1]![1], 0.75)] as [number, number]]));
  const out: [number, number, number, number][] = [];
  for (const [x, y] of way) {
    if (out.length && Math.hypot(x - out[out.length - 1]![0], y - out[out.length - 1]![1]) < 11) continue;
    const k = at(x, y);
    let most = 0;
    for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const q = k + v * cols + u; if (q >= 0 && q < N && held[q] === 3) most = Math.max(most, flow[q]!); }
    const own = held[k] === 3 ? clamp(2.6 + 0.0068 * Math.sqrt(most), 3.2, half * 1.25) : half;
    out.push([x, y, WATER_Y, lake ? half : own]);
  }
  out.push([...way[way.length - 1]!, WATER_Y, out[out.length - 1]![3]]);
  for (let r = 0; r < 4; r++) for (let i = 1; i < out.length - 1; i++) out[i]![3] = (out[i - 1]![3] + out[i]![3] * 2 + out[i + 1]![3]) / 4;
  courses.push({ lava: false, pts: out });
}
log(`${courses.length} courses`);

// Lakes in the high country and in the ice: where a valley is broad and nearly level.
{
  const spots: [number, number, number][] = [];
  for (let j = 14; j < rows - 14; j++) for (let i = 14; i < cols - 14; i++) {
    const k = j * cols + i;
    if (held[k] || hot[k]! > 0 || z[k]! < 5 || flow[k]! < 9000 || !inWorld(X(k), Z(k), 70)) continue;
    const c = climateAt(X(k), Z(k));
    if (c.ice < 0.9 && !(z[k]! > 32 && z[k]! < 150)) continue;
    let rough = 0;
    for (let a = 0; a < 12; a++) rough = Math.max(rough, Math.abs(z[at(X(k) + Math.cos(a * 0.524) * 34, Z(k) + Math.sin(a * 0.524) * 34)]! - z[k]!));
    spots.push([rough, k, c.ice > 0.9 ? 1 : 0]);
  }
  spots.sort((a, b) => a[0] - b[0]);
  const taken: number[] = [0, 0];
  for (const [rough, k, frozen] of spots) {
    const [x, y] = [X(k), Z(k)];
    if (rough > (frozen ? 15 : 11) || taken[frozen]! >= (frozen ? 9 : 8) || pools.some((p) => Math.hypot(p[0] - x, p[1] - y) < 240) || Math.hypot(x - BOREAL.x, y - BOREAL.z) < 230) continue;
    taken[frozen]!++;
    const r = 21 + hashy(k) * 15;
    const level = z[k]!;
    pools.push([x, y, r, level, frozen]);
    for (let v = -13; v <= 13; v++) for (let u = -13; u <= 13; u++) {
      const q = k + v * cols + u;
      const d = Math.hypot(u, v) * cell;
      if (!held[q]) { z[q] = lerp(level + 0.5, z[q]!, smoothstep(r, r + 62, d)); if (frozen) ice[q] = Math.min(ice[q]!, smoothstep(r, r + 30, d)); }
    }
  }
  log(`${pools.length} pools`);
}
// Valley floors: every stream has worn itself some level ground.
for (const { lava, pts } of courses) for (let i = 0; i < pts.length - 1; i++) {
  const [a, b] = [pts[i]!, pts[i + 1]!];
  const plain = a[2] <= WATER_Y + 0.5 ? 20 + a[3] * 1.5 : 5 + a[3] * 2.2;
  const r = Math.ceil((plain + 30) / cell);
  const k = at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) {
    const q = k + v * cols + u;
    if (q < 0 || q >= N || held[q] === 1 || held[q] === 2) continue;
    const [x, y] = [X(q), Z(q)];
    const t = clamp(((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1), 0, 1);
    const d = Math.hypot(x - lerp(a[0], b[0], t), y - lerp(a[1], b[1], t));
    const floor = lerp(a[2], b[2], t) + 1 + Math.max(0, d - a[3]) * 0.045;
    if (d < plain + 30) z[q] = Math.min(z[q]!, lerp(floor, Math.max(z[q]!, floor), smoothstep(plain * 0.5, plain + 30, d)));
    if (d < cell * 1.2 && !lava) z[q] = Math.max(z[q]!, lerp(a[2], b[2], t) + 0.6);
  }
}

// Written down: heights in steps of a quarter metre, each as its difference from what its neighbours suggest.
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const q = new Int32Array(N);
const parts: string[] = [];
let zero = 0;
const flush = () => { while (zero > 0) { const n = Math.min(zero, 64); parts.push(n === 1 ? 'A' : '-' + DIGITS[n - 1]); zero -= n; } };
for (let k = 0; k < N; k++) {
  const [a, b, c] = [k % cols ? q[k - 1]! : 0, k >= cols ? q[k - cols]! : 0, k % cols && k >= cols ? q[k - cols - 1]! : 0];
  const guess = c >= Math.max(a, b) ? Math.min(a, b) : c <= Math.min(a, b) ? Math.max(a, b) : a + b - c;
  const v = held[k] === 1 && shoreAt(X(k), Z(k)).inland < -30 ? guess : Math.round((held[k] === 1 ? 1.5 : z[k]!) * 4);
  q[k] = v;
  const d = v - guess;
  const code = d >= 0 ? d * 2 : -d * 2 - 1;
  if (code === 0) { zero++; continue; }
  flush();
  parts.push(code < 62 ? DIGITS[code]! : '_' + DIGITS[code >> 6]! + DIGITS[code & 63]!);
}
flush();
// How wet the ground is, and where glaciers lie, every four cells.
const [mw, mh] = [Math.ceil(cols / 4), Math.ceil(rows / 4)];
let wet = '';
for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) {
  let [m, c, n] = [0, 0, 0];
  for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) {
    const k = Math.min(rows - 1, j * 4 + v) * cols + Math.min(cols - 1, i * 4 + u);
    m = Math.max(m, held[k] === 3 ? 1 : clamp((Math.log2(flow[k]! + 1) - 9) / 9, 0, 1));
    c += ice[k]!;
    n++;
  }
  const own = held[Math.min(rows - 1, j * 4 + 2) * cols + Math.min(cols - 1, i * 4 + 2)];
  wet += own === 1 ? 'A' : DIGITS[Math.round(m * 7) * 8 + Math.round((c / n) * 7)];
}
wet = wet.replace(/A{3,}/g, (m) => `(${m.length.toString(36)})`);
const ints = courses.map(({ lava, pts }) => {
  let [px, pz, py] = [0, 0, 0];
  return (lava ? 'L' : '') + pts.map(([x, y, l, h]) => {
    const p = [Math.round(x), Math.round(y), Math.round(l * 10)] as const;
    const out = `${(p[0] - px).toString(36)} ${(p[1] - pz).toString(36)} ${(p[2] - py).toString(36)} ${Math.round(h * 10).toString(36)}`;
    [px, pz, py] = p;
    return out;
  }).join(' ');
}).join(',');
const text = parts.join('');
writeFileSync(new URL('../shared/src/relief-data.ts', import.meta.url), `/** The land as mountains rose and water wore it down; made by tools/land.ts, read by relief.ts. */
export const RELIEF = '${text}';
/** Every four cells: how much water passes (high three bits) and how much of it is glacier. Runs of A are written as (length). */
export const RELIEF_WET = '${wet}';
/** Courses of water and, with an L, of lava: steps in x and z, level in tenths of a metre, half width in tenths; base 36. */
export const RELIEF_COURSES = '${ints}';
/** Level waters above the sea: x, z, radius, level, and 0 water, 1 ice, 2 lava. */
export const RELIEF_POOLS: readonly (readonly [number, number, number, number, number])[] = ${JSON.stringify(pools.map((p) => p.map((v) => +v.toFixed(1))))};
`);
log(`heights ${text.length >> 10} KB, wet ${wet.length >> 10} KB, courses ${ints.length >> 10} KB`);

if (process.argv[2]) {
  // Bare relief under a low sun.
  const px = Buffer.alloc(N * 3);
  for (let k = 0; k < N; k++) {
    const e = z[k]!;
    const [dx, dz] = [((z[k + 1] ?? e) - (z[k - 1] ?? e)) / 16, ((z[k + cols] ?? e) - (z[k - cols] ?? e)) / 16];
    const light = clamp(0.62 + (dx + dz) * 0.55, 0.15, 1.25);
    const t = clamp(e / 190, 0, 1);
    const c = held[k] === 1 ? [40, 80, 110] : held[k] === 3 ? [70, 140, 190] : hot[k]! > 0.5 ? [96 + t * 60, 80 + t * 50, 78 + t * 50] : [lerp(120, 236, t), lerp(150, 226, t), lerp(96, 214, t)];
    for (let n = 0; n < 3; n++) px[k * 3 + n] = clamp(held[k] === 1 || held[k] === 3 ? c[n]! : lerp(c[n]!, ice[k]! > 0.4 ? [120, 190, 225][n]! : c[n]!, 0.8) * light, 0, 255);
  }
  for (const { lava, pts } of courses) for (const [x, y] of pts) { const k = at(x, y); px.set(lava ? [255, 110, 30] : [60, 130, 190], k * 3); }
  await sharp(px, { raw: { width: cols, height: rows, channels: 3 } }).resize(cols * 2).png().toFile(process.argv[2]);
}
