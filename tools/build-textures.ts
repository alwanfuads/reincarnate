/**
 * Paints tileable surface textures into assets/tex.
 * R, G: surface normal. B: brightness detail. Alpha is avoided: browsers premultiply it.
 */
import sharp from 'sharp';
import { createRng } from '../shared/src/math.ts';
import { hash2 } from '../shared/src/noise.ts';

const N = 1024;
const wrap = (i: number, n: number) => ((i % n) + n) % n;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
type Field = (u: number, v: number) => number;

/** Periodic gradient-free value noise with `nx` x `ny` cells per tile, in -1..1. */
const value = (nx: number, ny: number, seed: number): Field => (u, v) => {
  const x = u * nx;
  const y = v * ny;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const h = (i: number, j: number) => hash2(wrap(ix + i, nx), wrap(iy + j, ny), seed) * 2 - 1;
  return mix(mix(h(0, 0), h(1, 0), sx), mix(h(0, 1), h(1, 1), sx), sy);
};
const fbm = (nx: number, ny: number, octaves: number, seed: number, gain = 0.5): Field => {
  const parts = Array.from({ length: octaves }, (_, o) => value(nx << o, ny << o, seed + o));
  return (u, v) => {
    let a = 0.5;
    let s = 0;
    for (const p of parts) {
      s += p(u, v) * a;
      a *= gain;
    }
    return s;
  };
};
/** Distances to the nearest and second nearest scattered point, plus the winner's id. */
const cells = (n: number, seed: number, jitter = 0.9) => (u: number, v: number): [number, number, number] => {
  const x = u * n;
  const y = v * n;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let a = 9;
  let b = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = wrap(ix + i, n);
      const cy = wrap(iy + j, n);
      const px = ix + i + 0.5 + (hash2(cx, cy, seed) - 0.5) * jitter;
      const py = iy + j + 0.5 + (hash2(cx, cy, seed + 1) - 0.5) * jitter;
      const d = Math.hypot(px - x, py - y);
      if (d < a) {
        b = a;
        a = d;
        id = hash2(cx, cy, seed + 2);
      } else if (d < b) b = d;
    }
  }
  return [a, b, id];
};

/** Broken faces: every block is a plane of its own lean. Gives its height, the distance to the nearest joint, and how far it faces the sky. */
const blocks = (nx: number, ny: number, seed: number, lean: number) => (u: number, v: number): [number, number, number] => {
  const [x, y] = [u * nx, v * ny];
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  let [a, b, h, up] = [9, 9, 0, 0];
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const [cx, cy] = [wrap(ix + i, nx), wrap(iy + j, ny)];
    const dx = x - (ix + i + 0.5 + (hash2(cx, cy, seed) - 0.5) * 0.9);
    const dy = y - (iy + j + 0.5 + (hash2(cx, cy, seed + 1) - 0.5) * 0.9);
    // Corners, not bubbles: blocks are square-cut.
    const d = Math.max(Math.abs(dx), Math.abs(dy)) * 0.65 + (Math.abs(dx) + Math.abs(dy)) * 0.3;
    if (d < a) {
      b = a;
      a = d;
      const [gx, gy] = [hash2(cx, cy, seed + 3) - 0.5, hash2(cx, cy, seed + 4) - 0.5];
      h = hash2(cx, cy, seed + 2) * 0.8 + (gx * dx + gy * dy) * lean * 2;
      up = gy + gx * 0.35;
    } else if (d < b) b = d;
  }
  return [h, b - a, up];
};

/** A weathered rock face: blocks within blocks, split along joints and beds, with crumbled edges. */
function cliff(): [Field, Field] {
  const [warp1, warp2] = [fbm(5, 6, 6, 1, 0.55), fbm(6, 5, 6, 9, 0.55)];
  const sets = [blocks(4, 5, 500, 1.3), blocks(8, 15, 520, 1.3), blocks(19, 37, 540, 1.2), blocks(47, 71, 560, 1)];
  const fine = fbm(40, 40, 5, 30, 0.66);
  const lumps = fbm(5, 5, 6, 24, 0.55);
  const stain = fbm(17, 2, 5, 60);
  const wear = fbm(6, 6, 4, 70);
  // Most joints are only a change of plane; here and there one gapes.
  const gape = fbm(7, 7, 4, 80);
  const at = (u: number, v: number) => {
    const [x, y] = [u + warp1(u, v) * 0.05, v + warp2(u, v) * 0.045];
    const worn = step(-0.25, 0.35, wear(u, v));
    return sets.map((f, k) => f(x + fine(u, v) * 0.004, y) .concat(k < 2 ? 1 : 0.35 + worn * 0.65)) as [number, number, number, number][];
  };
  const height: Field = (u, v) => {
    let h = lumps(u, v) * 0.5 + fine(u, v) * 0.13;
    const open = step(0.05, 0.4, gape(u, v));
    at(u, v).forEach(([y, edge, , w], k) => { h += (y * [0.5, 0.34, 0.17, 0.07][k]! - (1 - step(0, [0.04, 0.07, 0.1, 0.12][k]!, edge)) * [0.16, 0.1, 0.04, 0.015][k]! * open) * w; });
    return h;
  };
  const tone: Field = (u, v) => {
    let t = 0.56 + stain(u + warp1(u, v) * 0.04, v) * 0.16 + fine(u, v) * 0.26 + lumps(u, v) * 0.16;
    const open = step(0.05, 0.4, gape(u, v));
    at(u, v).forEach(([, edge, up, w], k) => { t += (up * [0.34, 0.36, 0.3, 0.2][k]! - (1 - step(0, [0.03, 0.05, 0.08, 0.12][k]!, edge)) * [0.3, 0.2, 0.08, 0.03][k]! * open) * w; });
    return t;
  };
  return [height, tone];
}

/** Moss and short turf: soft cushions covered in tiny fronds. */
function moss(): [Field, Field] {
  const rng = createRng(3);
  const H = new Float32Array(N * N);
  const T = new Float32Array(N * N).fill(0.28);
  const cushion = fbm(7, 7, 4, 100);
  for (let k = 0; k < 62000; k++) {
    let x = rng() * N;
    let y = rng() * N;
    let a = rng() * 6.283;
    const len = 9 + rng() * 17;
    const bright = 0.42 + rng() * 0.45;
    const base = (k / 62000) * 0.5 + cushion(x / N, y / N) * 0.6;
    for (let s = 0; s < len; s++) {
      a += (rng() - 0.5) * 0.35;
      x += Math.cos(a);
      y += Math.sin(a);
      const h = base + (s / len) * 0.22;
      for (let w = 0; w < 2; w++) {
        const i = wrap(Math.round(y + w * Math.cos(a)), N) * N + wrap(Math.round(x - w * Math.sin(a)), N);
        if (h < H[i]!) continue;
        H[i] = h;
        T[i] = bright * (0.55 + 0.5 * (s / len)) * (w ? 0.8 : 1);
      }
    }
  }
  const at = (a: Float32Array): Field => (u, v) => a[wrap(Math.floor(v * N), N) * N + wrap(Math.floor(u * N), N)]!;
  const tone = at(T);
  return [at(H), (u, v) => tone(u, v) * (0.92 + cushion(u, v) * 0.5)];
}

/** River pebbles over grit. */
function pebbles(): [Field, Field] {
  const layers = [cells(9, 200), cells(17, 210), cells(33, 220)];
  const grit = fbm(60, 60, 4, 230, 0.7);
  const rough = fbm(16, 16, 4, 240);
  const pick = (u: number, v: number): [number, number] => {
    let h = grit(u, v) * 0.1;
    let t = 0.4 + grit(u, v) * 0.35;
    layers.forEach((c, k) => {
      const [a, b, id] = c(u + rough(u, v) * 0.012, v);
      if (id < 0.3) return;
      const r = Math.min(1, (b - a) / 0.55);
      const dome = Math.sqrt(Math.max(0, r)) * [0.62, 0.42, 0.28][k]!;
      if (r > 0.12 && dome > h) {
        h = dome;
        t = 0.32 + ((id * 7.3) % 1) * 0.42 + rough(u, v) * 0.16 + grit(u, v) * 0.1;
      }
    });
    return [h, t];
  };
  return [(u, v) => pick(u, v)[0], (u, v) => pick(u, v)[1]];
}

async function write(name: string, [height, tone]: [Field, Field], strength: number): Promise<void> {
  const h = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) h[y * N + x] = height(x / N, y / N);
  const out = Buffer.alloc(N * N * 3);
  const at = (x: number, y: number) => h[wrap(y, N) * N + wrap(x, N)]!;
  let mean = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      // Wide-kernel concavity darkens gaps like ambient occlusion.
      const around = (at(x + 7, y) + at(x - 7, y) + at(x, y + 7) + at(x, y - 7)) / 4;
      const ao = Math.min(1.15, Math.max(0.25, 1 - (around - at(x, y)) * 1.6));
      const t = Math.min(1, Math.max(0, tone(x / N, y / N) * ao));
      mean += t;
      out.set([Math.round((-dx * inv * 0.5 + 0.5) * 255), Math.round((-dy * inv * 0.5 + 0.5) * 255), Math.round(t * 255)], (y * N + x) * 3);
    }
  }
  mean /= N * N;
  // Every texture averages 0.5, so it can be multiplied in without shifting colours.
  for (let i = 2; i < out.length; i += 3) out[i] = Math.min(255, Math.round((out[i]! * 0.5) / mean));
  const info = await sharp(out, { raw: { width: N, height: N, channels: 3 } }).webp({ quality: 88, effort: 5, smartSubsample: true })
    .toFile(new URL(`../assets/tex/${name}.webp`, import.meta.url).pathname);
  console.log(name, `${(info.size / 1024).toFixed(0)} KB`);
}

/**
 * Flagstones cut to fit each other, for a walk 1.58 m wide; repeats every 6.32 m along v only.
 * B: brightness of each stone; joints stay near 0.
 */
async function paving(): Promise<void> {
  const [W, H] = [512, 2048];
  const rng = createRng(77);
  const LONG = H / W;
  // Seeds in widths; a few relaxation rounds even them out without making them regular.
  let seeds = Array.from({ length: 50 }, () => [rng(), rng() * LONG, 0.9 + rng() * 0.2] as [number, number, number]);
  const nearest = (x: number, y: number): [number, number, number, number] => {
    let [a, b, ia, ib] = [9, 9, 0, 0];
    seeds.forEach(([sx, sy, w], i) => {
      let dy = y - sy;
      dy -= Math.round(dy / LONG) * LONG;
      const d = Math.hypot(x - sx, dy) * w;
      if (d < a) [b, ib, a, ia] = [a, ia, d, i];
      else if (d < b) [b, ib] = [d, i];
    });
    return [a, b, ia, ib];
  };
  for (let round = 0; round < 3; round++) {
    const sum = seeds.map(() => [0, 0, 0]);
    for (let j = 0; j < 256; j++) for (let i = 0; i < 64; i++) {
      const [x, y] = [(i + 0.5) / 64, ((j + 0.5) / 256) * LONG];
      const k = nearest(x, y)[2];
      let dy = y - seeds[k]![1];
      dy -= Math.round(dy / LONG) * LONG;
      sum[k]![0] += x;
      sum[k]![1] += dy;
      sum[k]![2]++;
    }
    seeds = seeds.map(([x, y, w], k) => { const [sx, sy, n] = sum[k] as [number, number, number]; return n ? [mix(x, sx / n, 0.8), wrap(y + (sy / n) * 0.8, LONG), w] : [x, y, w]; });
  }
  const wob = fbm(7, 28, 3, 300);
  const chisel = fbm(40, 160, 4, 310, 0.6);
  const broad = fbm(5, 20, 4, 320);
  const h = new Float32Array(W * H);
  const t = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const [u, v] = [i / W, j / H];
    const x = u + wob(u, v) * 0.012;
    const [a, b, k, n] = nearest(x, v * LONG + wob(v, u) * 0.012);
    const [p, q] = [seeds[k]!, seeds[n]!];
    let dy = p[1] - q[1];
    dy -= Math.round(dy / LONG) * LONG;
    // Distance to the joint, in widths; the kerbs close both sides.
    const edge = Math.min((b * b - a * a) / (2 * Math.hypot(p[0] - q[0], dy)), u + 0.012, 1 - u + 0.012);
    const on = step(0.008, 0.016, edge);
    const id = hash2(k, 5, 330);
    // Worn round at the rim, each stone tilted a touch its own way.
    const rim = step(0.008, 0.05, edge);
    const tilt = ((id - 0.5) * (x - p[0]) + (hash2(k, 6, 330) - 0.5) * dy * 0.3) * 0.25;
    h[j * W + i] = on * (0.55 + rim * 0.32 + tilt + chisel(u, v) * 0.05 + broad(u, v) * 0.1) + (1 - on) * (0.3 + chisel(u, v) * 0.14);
    t[j * W + i] = on * (0.42 + id * 0.36 + broad(u, v) * 0.16 + chisel(u, v) * 0.14) * mix(0.72, 1, rim) + (1 - on) * (0.1 + chisel(u, v) * 0.04);
  }
  const out = Buffer.alloc(W * H * 3);
  const at = (x: number, y: number) => h[wrap(y, H) * W + Math.min(W - 1, Math.max(0, x))]!;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const [dx, dy] = [(at(i + 1, j) - at(i - 1, j)) * 6, (at(i, j + 1) - at(i, j - 1)) * 6];
    const inv = 0.5 / Math.hypot(dx, dy, 1);
    out.set([(-dx * inv + 0.5) * 255, (-dy * inv + 0.5) * 255, Math.min(1, Math.max(0, t[j * W + i]!)) * 255].map(Math.round), (j * W + i) * 3);
  }
  const info = await sharp(out, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 90, effort: 5, smartSubsample: true })
    .toFile(new URL('../assets/tex/paving.webp', import.meta.url).pathname);
  console.log('paving', `${(info.size / 1024).toFixed(0)} KB`);
}

const only = process.argv[2];
const all: Record<string, () => Promise<void>> = {
  cliff: () => write('cliff', cliff(), 16),
  moss: () => write('moss', moss(), 4),
  pebbles: () => write('pebbles', pebbles(), 14),
  paving,
};
for (const [name, run] of Object.entries(all)) if (!only || only === name) await run();
