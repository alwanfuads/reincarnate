/**
 * Sculpts the nine-tailed guardian from distance fields, then bakes fur, gold, silk and
 * shading onto a light mesh: client/public/models/fox.glb and tex/fox-*.webp
 *   node --import ./tools/resolve.mjs tools/build-fox.ts
 * The statue sits on y = 0, faces +z and is about 9.5 m tall at size 1.
 */
import { writeFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { clamp, createRng, lerp, smoothstep } from '../shared/src/math.ts';
import { noise } from '../shared/src/noise.ts';

type V = [number, number, number];
const SIZE = 1024;
const TURN = 0.0;

const smin = (a: number, b: number, k: number): number => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

/** Capsule whose radius changes along its length. Also reports the position along it. */
let along = 0;
function bone(x: number, y: number, z: number, a: V, b: V, ra: number, rb: number): number {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
  along = t;
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - (ra + (rb - ra) * t);
}
function ball(x: number, y: number, z: number, c: V, r: V): number {
  const [px, py, pz] = [(x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]];
  const k0 = Math.hypot(px, py, pz);
  const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
}

// Nine plumes fan out behind the back and curl over at their tips.
interface Tail { p: V[]; r: number[] }
const TAILS: Tail[] = Array.from({ length: 9 }, (_, i) => {
  const k = i - 4;
  const side = Math.sign(k);
  const fan = (k / 4) * 1.5;
  const len = 9.4 - Math.abs(k) * 0.62;
  const layer = -2.3 - (i % 2) * 0.95 + Math.abs(k) * 0.08;
  const p: V[] = [];
  const r: number[] = [];
  const n = 13;
  let [x, y, z] = [k * 0.13, 1.1, -1.7];
  for (let j = 0; j <= n; j++) {
    const t = j / n;
    p.push([x, y, z]);
    r.push(0.3 + 0.78 * Math.sin(Math.min(1, t * 1.12) * Math.PI) ** 0.8 * (0.55 + 0.45 * t) * (t > 0.97 ? 0.4 : 1));
    // Starts upright-ish, sweeps to its place in the fan, then the tip rolls outwards.
    const a = fan * (0.45 + 0.75 * smoothstep(0, 0.45, t)) + (side || 0.35) * smoothstep(0.66, 1, t) * 1.35 - side * 0.28 * Math.sin(t * Math.PI);
    const s = len / n;
    x += Math.sin(a) * s;
    y = Math.max(r[j]! * 0.9, y + Math.cos(a) * s);
    z += (layer - z) * 0.3 * (t < 0.5 ? 1 : 0.2) + smoothstep(0.7, 1, t) * 0.1;
  }
  return { p, r };
});
const tailBox = TAILS.map((t) => [0, 1, 2].map((c) => [Math.min(...t.p.map((q) => q[c]!)) - 1.1, Math.max(...t.p.map((q) => q[c]!)) + 1.1]));

/** Everything a texel needs to know about the surface it sits on. */
const hit = { tail: -1, t: 0, head: 0 };

function tails(x: number, y: number, z: number): number {
  let best = 1e3;
  for (let i = 0; i < 9; i++) {
    const b = tailBox[i]!;
    const gap = Math.hypot(Math.max(b[0]![0]! - x, 0, x - b[0]![1]!), Math.max(b[1]![0]! - y, 0, y - b[1]![1]!), Math.max(b[2]![0]! - z, 0, z - b[2]![1]!));
    if (gap > 0.6 || gap > best) { best = Math.min(best, gap + 0.5); continue; }
    const { p, r } = TAILS[i]!;
    let d = 1e3;
    let at = 0;
    for (let j = 0; j < p.length - 1; j++) {
      const e = bone(x, y, z, p[j]!, p[j + 1]!, r[j]!, r[j + 1]!);
      if (e < d) { d = e; at = (j + along) / (p.length - 1); }
    }
    if (d < best) { hit.tail = i; hit.t = at; }
    best = smin(best, d, 0.1);
  }
  return best;
}

const mx = (x: number): number => Math.abs(x);
function head(x0: number, y0: number, z0: number): number {
  const c = Math.cos(TURN);
  const s = Math.sin(TURN);
  const x = mx(c * x0 - s * (z0 - 0.9));
  const z = s * x0 + c * (z0 - 0.9) + 0.9;
  const y = y0;
  let d = ball(x, y, z, [0, 7.95, 1.1], [0.86, 0.74, 0.95]);
  d = smin(d, bone(x, y, z, [0, 7.78, 1.75], [0, 7.5, 3.05], 0.46, 0.17), 0.34);
  d = smin(d, bone(x, y, z, [0, 8.14, 1.6], [0, 7.68, 2.95], 0.22, 0.13), 0.24);
  d = smin(d, bone(x, y, z, [0, 7.42, 1.7], [0, 7.3, 2.7], 0.3, 0.12), 0.1);
  // Cheek ruffs sweep back and down.
  d = smin(d, bone(x, y, z, [0.5, 7.65, 1.3], [0.98, 7.2, 0.5], 0.42, 0.1), 0.25);
  d = smin(d, bone(x, y, z, [0.4, 7.4, 1.2], [0.72, 6.8, 0.6], 0.36, 0.08), 0.22);
  // Brow ridge, then the almond eye pressed in below it.
  d = smin(d, bone(x, y, z, [0.2, 8.16, 1.9], [0.72, 8.4, 1.25], 0.13, 0.13), 0.16);
  d = Math.max(d, -ball(x, y, z, [0.45, 8.0, 1.98], [0.3, 0.1, 0.2]));
  d = Math.min(d, ball(x, y, z, [0.42, 8.0, 1.8], [0.24, 0.13, 0.2]));
  d = smin(d, ball(x, y, z, [0, 7.66, 3.12], [0.17, 0.13, 0.13]), 0.05);
  // Mouth line.
  d = Math.max(d, -ball(x, y, z, [0, 7.43, 2.75], [0.36, 0.028, 0.95]));
  // Tall ears, hollowed from the front.
  let ear = bone(x, y, z, [0.44, 8.35, 0.95], [0.76, 10.0, 0.62], 0.46, 0.05);
  ear = Math.max(ear, -bone(x, y, z, [0.48, 8.5, 1.4], [0.79, 9.8, 0.86], 0.34, 0.04));
  return smin(d, ear, 0.16);
}

function trunk(x0: number, y: number, z: number): number {
  const x = mx(x0);
  let d = bone(x, y, z, [0, 1.55, -1.35], [0, 3.3, -0.5], 1.32, 1.22);
  d = smin(d, bone(x, y, z, [0, 3.3, -0.5], [0, 4.9, 0.25], 1.22, 1.2), 0.5);
  d = smin(d, bone(x, y, z, [0, 4.9, 0.25], [0, 6.4, 0.62], 1.12, 0.82), 0.5);
  d = smin(d, bone(x, y, z, [0, 6.4, 0.62], [0, 7.6, 0.9], 0.8, 0.66), 0.35);
  d = smin(d, ball(x, y, z, [0, 4.55, 1.05], [0.82, 1.45, 0.72]), 0.45);
  // Hind legs folded beneath, fore legs straight and proud.
  d = smin(d, ball(x, y, z, [1.12, 1.45, -0.75], [0.78, 1.38, 1.5]), 0.28);
  d = smin(d, bone(x, y, z, [1.28, 0.42, -1.2], [1.42, 0.36, 1.15], 0.44, 0.36), 0.16);
  d = smin(d, ball(x, y, z, [1.43, 0.3, 1.32], [0.42, 0.33, 0.58]), 0.12);
  d = smin(d, bone(x, y, z, [0.74, 4.3, 0.75], [0.72, 2.5, 0.95], 0.68, 0.4), 0.3);
  d = smin(d, bone(x, y, z, [0.72, 2.5, 0.95], [0.62, 0.75, 1.5], 0.4, 0.31), 0.15);
  let paw = ball(x, y, z, [0.62, 0.3, 1.82], [0.42, 0.34, 0.6]);
  for (const [px, pz] of [[0.62, 2.35], [1.43, 1.85]] as const) for (const s of [-0.13, 0.13]) paw = Math.max(paw, -ball(x, y, z, [px + s, 0.42, pz], [0.03, 0.3, 0.28]));
  d = smin(d, paw, 0.14);
  return Math.max(d, -y);
}

/** Silk mantle: positive inside. A bib in front, a long cape over the back. */
function silk(x: number, y: number, z: number): number {
  const back = smoothstep(0.9, -0.6, z);
  const hem = lerp(5.0 - 1.75 * Math.max(0, 1 - Math.abs(x) / 0.85), 3.0 - 0.9 * smoothstep(0.2, -1.4, z), back);
  return Math.min(y - hem, 6.25 + (z - 0.6) * -0.24 - y, 0.9);
}
function gold(x: number, y: number, z: number): number {
  // Collar ring tilted around the neck, a medallion and two bells.
  const yy = y - 6.15 + (z - 0.6) * 0.24;
  const r = Math.hypot(x, z - 0.58);
  let d = Math.hypot(Math.max(Math.abs(r - 1.03) - 0.05, 0), Math.max(Math.abs(yy) - 0.2, 0)) - 0.06;
  d = Math.min(d, ball(x, y, z, [0, 5.72, 1.72], [0.42, 0.42, 0.16]), Math.hypot(Math.abs(x) - 0.66, y - 5.85, z - 1.42) - 0.15);
  return d;
}

const body = (x: number, y: number, z: number): number => smin(smin(trunk(x, y, z), head(x, y, z), 0.3), tails(x, y, z), 0.14);

function field(x: number, y: number, z: number): number {
  let d = body(x, y, z);
  if (y > 2 && y < 7.2 && z > -2) {
    const t = trunk(x, y, z);
    // The cloth floats a hand's breadth above the fur, with soft folds.
    const fold = Math.sin(Math.atan2(x, z - 0.2) * 11 + y * 0.8) * 0.035;
    const s = silk(x, y, z);
    if (s > -0.1) d = Math.min(d, Math.max(t - 0.1 - fold, -s));
    d = Math.min(d, gold(x, y, z));
  }
  return d;
}

/** Carved fur: grooves that follow each tail, and layered tufts on the body. */
function relief(x: number, y: number, z: number): number {
  hit.tail = -1;
  const tl = tails(x, y, z);
  const tr = Math.min(trunk(x, y, z), head(x, y, z));
  if (tl < tr) {
    const { p } = TAILS[hit.tail]!;
    const f = hit.t * (p.length - 1);
    const j = Math.min(p.length - 2, Math.floor(f));
    const [a, b] = [p[j]!, p[j + 1]!];
    const k = f - j;
    const d: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d);
    // Angle around the tail's axis, measured from the sideways direction in the fan plane.
    const side: V = [d[1] / l, -d[0] / l, 0];
    const sl = Math.hypot(...side) || 1;
    const q: V = [x - a[0] - d[0] * k, y - a[1] - d[1] * k, z - a[2] - d[2] * k];
    const u = (q[0] * side[0] + q[1] * side[1]) / sl;
    const ang = Math.atan2(q[2], u);
    const wave = hit.t * 5 + noise(hit.t * 9 + hit.tail * 7, ang * 1.3, 3) * 0.5;
    const ca = Math.cos(ang + wave * 0.18) * 7;
    const sa = Math.sin(ang + wave * 0.18) * 7;
    const strand = Math.abs(noise(ca, sa + hit.tail * 13 + hit.t * 1.6, 5)) * 0.8 + Math.abs(noise(ca * 2.4, sa * 2.4 + hit.t * 3, 6)) * 0.45;
    return (strand - 0.35) * 0.19 * smoothstep(0, 0.12, hit.t);
  }
  const face = smoothstep(1.3, 2.1, z) * smoothstep(6.9, 7.3, y);
  const legs = smoothstep(2.6, 1.4, y) * smoothstep(0.2, 0.9, z);
  // Tufts hang downwards: stretched noise, warped so rows break up.
  const ang = Math.atan2(x, z + 0.4) * 5;
  const warp = noise(ang * 0.8, y * 0.9, 8) * 0.7;
  const a = Math.abs(noise(ang * 1.5 + warp, y * 0.85 + Math.abs(x) * 0.3, 9));
  const b = Math.abs(noise(ang * 3.4 + warp, y * 1.7, 10));
  return ((a * 0.9 + b * 0.5) - 0.35) * 0.15 * (1 - face * 0.85) * (1 - legs * 0.6);
}

// Marching region and a coarse pass that skips empty space.
const LO: V = [-9.2, -0.15, -5];
const HI: V = [9.2, 11.4, 4];
const H = 0.085;
const N = [0, 1, 2].map((k) => Math.ceil((HI[k]! - LO[k]!) / H) + 1) as V;
const B = 8;
const grid = new Float32Array(N[0] * N[1] * N[2]).fill(1);
const id = (i: number, j: number, k: number): number => (k * N[1] + j) * N[0] + i;
for (let k = 0; k < N[2]; k += B) for (let j = 0; j < N[1]; j += B) for (let i = 0; i < N[0]; i += B) {
  const half = (B * H) / 2;
  const c = field(LO[0] + i * H + half, LO[1] + j * H + half, LO[2] + k * H + half);
  const near = Math.abs(c) < half * 2.9;
  for (let kk = k; kk < Math.min(N[2], k + B); kk++) for (let jj = j; jj < Math.min(N[1], j + B); jj++) for (let ii = i; ii < Math.min(N[0], i + B); ii++) {
    grid[id(ii, jj, kk)] = near ? field(LO[0] + ii * H, LO[1] + jj * H, LO[2] + kk * H) : Math.sign(c);
  }
}

/** Surface nets: one vertex per crossed cell, one quad per crossed edge. */
const cell = new Int32Array(grid.length).fill(-1);
const pos: number[] = [];
const idx: number[] = [];
for (let k = 0; k < N[2] - 1; k++) for (let j = 0; j < N[1] - 1; j++) for (let i = 0; i < N[0] - 1; i++) {
  let [sx, sy, sz, n] = [0, 0, 0, 0];
  const v = (a: number): number => grid[id(i + (a & 1), j + ((a >> 1) & 1), k + (a >> 2))]!;
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
    if (a & bit) continue;
    const [p, q] = [v(a), v(a | bit)];
    if (p < 0 === q < 0) continue;
    const t = p / (p - q);
    sx += (a & 1) + (bit === 1 ? t : 0);
    sy += ((a >> 1) & 1) + (bit === 2 ? t : 0);
    sz += (a >> 2) + (bit === 4 ? t : 0);
    n++;
  }
  if (!n) continue;
  cell[id(i, j, k)] = pos.length / 3;
  pos.push(LO[0] + (i + sx / n) * H, LO[1] + (j + sy / n) * H, LO[2] + (k + sz / n) * H);
}
const step = [1, N[0], N[0] * N[1]];
for (let k = 1; k < N[2] - 1; k++) for (let j = 1; j < N[1] - 1; j++) for (let i = 1; i < N[0] - 1; i++) {
  const o = id(i, j, k);
  for (let a = 0; a < 3; a++) {
    const inside = grid[o]! < 0;
    if (inside === grid[o + step[a]!]! < 0) continue;
    const [u, v] = [step[(a + 1) % 3]!, step[(a + 2) % 3]!];
    const q = [cell[o - u - v]!, cell[o - v]!, cell[o]!, cell[o - u]!];
    if (q.includes(-1)) continue;
    idx.push(...(inside ? [q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!] : [q[0]!, q[2]!, q[1]!, q[0]!, q[3]!, q[2]!]));
  }
}
console.log('sculpture', idx.length / 3, 'triangles');

const gradient = (f: (x: number, y: number, z: number) => number, x: number, y: number, z: number, e: number, out: V): V => {
  out[0] = f(x + e, y, z) - f(x - e, y, z);
  out[1] = f(x, y + e, z) - f(x, y - e, z);
  out[2] = f(x, y, z + e) - f(x, y, z - e);
  const l = Math.hypot(...out) || 1;
  for (let c = 0; c < 3; c++) out[c]! /= l;
  return out;
};

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const P = new Float32Array(pos);
const nrm = new Float32Array(P.length);
{ const g: V = [0, 0, 0]; for (let i = 0; i < P.length; i += 3) nrm.set(gradient(field, P[i]!, P[i + 1]!, P[i + 2]!, 0.05, g), i); }
const reduceTo = (ix: Uint32Array, p: Float32Array, n: Float32Array, tris: number): Uint32Array =>
  MeshoptSimplifier.simplifyWithAttributes(ix, p, 3, n, 3, [0.3, 0.3, 0.3], null, tris * 3, 0.1, [])[0];
const small = reduceTo(new Uint32Array(idx), P, nrm, 10500);
const [remap, count] = MeshoptSimplifier.compactMesh(small);
const lowP = new Float32Array(count * 3);
const lowN = new Float32Array(count * 3);
for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) for (let c = 0; c < 3; c++) { lowP[remap[i]! * 3 + c] = P[i * 3 + c]!; lowN[remap[i]! * 3 + c] = nrm[i * 3 + c]!; }

const { Api } = await import('xatlasjs/dist/node/api.mjs' as string);
const { default: create } = await import('xatlasjs/dist/node/xatlas.js' as string);
const Xatlas = Api(create);
const x = await new Promise<any>((done) => { const a = new Xatlas(() => queueMicrotask(() => done(a))); });
x.createAtlas();
x.addMesh(new Uint16Array(small), lowP, lowN, null, 'fox', true, false, 1);
const atlas = x.generateAtlas({ maxCost: 5, normalSeamWeight: 1, maxIterations: 2 }, { resolution: SIZE, padding: 3, bilinear: true }, true);
const r = atlas.meshes[0];
const low = { p: r.vertex.vertices as Float32Array, n: r.vertex.normals as Float32Array, uv: r.vertex.coords1 as Float32Array, i: Uint32Array.from(r.index) };
console.log('low', low.i.length / 3, 'triangles,', r.vertexCount, 'vertices, atlas', atlas.width, atlas.height, atlas.atlasCount);

// Bake: every texel is pulled onto the sculpture and asks it for colour, fur and shade.
const W = atlas.width as number;
const Ht = atlas.height as number;
const color = new Float32Array(W * Ht * 3);
const bump = new Float32Array(W * Ht * 3);
const done = new Uint8Array(W * Ht);
const rng = createRng(3);
const g: V = [0, 0, 0];
const carvedField = (a: number, b: number, c: number): number => body(a, b, c) - relief(a, b, c);
for (let t = 0; t < low.i.length; t += 3) {
  const v = [low.i[t]!, low.i[t + 1]!, low.i[t + 2]!];
  const q = v.map((i) => [low.uv[i * 2]! * W, low.uv[i * 2 + 1]! * Ht] as const);
  const area = (q[1]![0] - q[0]![0]) * (q[2]![1] - q[0]![1]) - (q[2]![0] - q[0]![0]) * (q[1]![1] - q[0]![1]);
  if (!area) continue;
  for (let py = Math.floor(Math.min(...q.map((e) => e[1]))); py <= Math.max(...q.map((e) => e[1])); py++) {
    for (let px = Math.floor(Math.min(...q.map((e) => e[0]))); px <= Math.max(...q.map((e) => e[0])); px++) {
      if (px < 0 || py < 0 || px >= W || py >= Ht) continue;
      const w1 = ((px + 0.5 - q[0]![0]) * (q[2]![1] - q[0]![1]) - (q[2]![0] - q[0]![0]) * (py + 0.5 - q[0]![1])) / area;
      const w2 = ((q[1]![0] - q[0]![0]) * (py + 0.5 - q[0]![1]) - (px + 0.5 - q[0]![0]) * (q[1]![1] - q[0]![1])) / area;
      const w0 = 1 - w1 - w2;
      const o = py * W + px;
      if (Math.min(w0, w1, w2) < -0.02 || done[o]) continue;
      done[o] = 1;
      let [X, Y, Z] = [0, 1, 2].map((c) => low.p[v[0]! * 3 + c]! * w0 + low.p[v[1]! * 3 + c]! * w1 + low.p[v[2]! * 3 + c]! * w2) as V;
      for (let s = 0; s < 2; s++) {
        const d = field(X, Y, Z);
        gradient(field, X, Y, Z, 0.03, g);
        X -= g[0] * d; Y -= g[1] * d; Z -= g[2] * d;
      }
      const flat: V = [...g];
      const clothy = Y > 2 && Y < 7.2 && Z > -2;
      const isGold = clothy && gold(X, Y, Z) < 0.03;
      const s = silk(X, Y, Z);
      const isSilk = !isGold && clothy && s > -0.03 && trunk(X, Y, Z) > 0.045 && body(X, Y, Z) > 0.04;
      let rgb: V;
      let cavity = 1;
      if (isGold) {
        rgb = [0.72, 0.42, 0.1];
        const a = Math.atan2(X, Z - 0.58) * 9;
        cavity = 0.75 + 0.25 * Math.sin(a) * Math.sin((Y - 6.15 + (Z - 0.6) * 0.24) * 16);
      } else if (isSilk) {
        rgb = [0.42, 0.022, 0.035];
        // Blossoms woven into the cloth, and a gilded hem.
        const [cu, cv] = [Math.atan2(X, Z - 0.2) * 1.5, Y];
        const cellX = Math.floor(cu / 0.95 + (Math.floor(cv / 0.85) & 1) * 0.5);
        const fx = cu - (cellX + 0.5 - (Math.floor(cv / 0.85) & 1) * 0.5) * 0.95;
        const fy = cv - (Math.floor(cv / 0.85) + 0.5) * 0.85;
        const rr = Math.hypot(fx, fy);
        const petal = 0.15 + 0.1 * Math.abs(Math.cos(Math.atan2(fx, fy) * 2.5));
        if (rr < petal && rr > 0.045) rgb = [0.78, 0.34, 0.36];
        if (s < 0.17) rgb = s > 0.04 && s < 0.13 ? [0.72, 0.42, 0.1] : [0.4, 0.2, 0.05];
      } else {
        const e = relief(X, Y, Z);
        gradient(carvedField, X, Y, Z, 0.022, g);
        cavity = clamp(0.8 + e * 4.2, 0.5, 1.14);
        const age = noise(X * 0.9 + 4, Y * 0.8 + Z * 0.6, 20) * 0.5 + noise(X * 3, Y * 2.6 + Z * 2, 21) * 0.3;
        const grey = 0.56 + age * 0.09;
        rgb = [grey, grey * 0.965, grey * 0.9];
        // Weather gathers low down and in the hollows.
        const grime = smoothstep(2.6, 0, Y) * 0.3 + Math.max(0, -age) * 0.2;
        rgb = [lerp(rgb[0], 0.27, grime), lerp(rgb[1], 0.27, grime), lerp(rgb[2], 0.2, grime)];
        const ax = Math.abs(X);
        if (ball(ax, Y, Z, [0.43, 8.0, 1.86], [0.23, 0.105, 0.2]) < 0.05) { rgb = [1, 0.5, 0.06]; cavity = 1; g.splice(0, 3, ...flat); if (ax > 0.4 && ax < 0.47) rgb = [0.05, 0.02, 0.01]; }
        else if (ball(ax, Y, Z, [0.43, 8.0, 1.86], [0.34, 0.17, 0.3]) < 0.05 || ball(ax, Y, Z, [0, 7.66, 3.12], [0.17, 0.13, 0.13]) < 0.04) rgb = [0.1, 0.07, 0.06];
        else if (bone(ax, Y, Z, [0.48, 8.6, 1.4], [0.79, 9.8, 0.86], 0.34, 0.04) < 0.07 && Y > 8.5) rgb = [rgb[0] * 0.72, rgb[1] * 0.58, rgb[2] * 0.52];
      }
      // Ambient shade from the distance field, in a few tilted directions.
      let shade = 0;
      for (let k = 0; k < 7; k++) {
        const a = k * 2.4 + rng() * 0.5;
        const sp = k ? 0.75 : 0;
        const dir: V = [flat[0] + Math.cos(a) * sp, flat[1] + 0.25 + Math.sin(a * 1.7) * sp * 0.6, flat[2] + Math.sin(a) * sp];
        const l = Math.hypot(...dir);
        let open = 1;
        for (const h of [0.22, 0.65, 1.5]) open = Math.min(open, Math.max(0, body(X + (dir[0] / l) * h, Y + (dir[1] / l) * h, Z + (dir[2] / l) * h)) / h * 1.5);
        shade += open / 7;
      }
      const ao = 0.28 + 0.72 * Math.min(1, shade * 1.1);
      for (let c = 0; c < 3; c++) { color[o * 3 + c] = rgb[c]! * (rgb[0] === 1 ? 1 : ao * cavity); bump[o * 3 + c] = g[c]!; }
    }
  }
}
// Bleed colours past the seams.
for (let pass = 0; pass < 5; pass++) {
  const was = done.slice();
  for (let o = 0; o < W * Ht; o++) {
    if (was[o]) continue;
    for (const n of [o - 1, o + 1, o - W, o + W]) if (was[n]) { for (let c = 0; c < 3; c++) { color[o * 3 + c] = color[n * 3 + c]!; bump[o * 3 + c] = bump[n * 3 + c]!; } done[o] = 1; break; }
  }
}
const srgb = (v: number): number => Math.round(clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1) * 255);
const save = (name: string, data: Uint8Array, quality: number) => sharp(data, { raw: { width: W, height: Ht, channels: 3 } })
  .webp({ quality, smartSubsample: true }).toFile(new URL(`../client/public/tex/${name}.webp`, import.meta.url).pathname);
await save('fox-color', Uint8Array.from(color, (v, i) => (done[Math.floor(i / 3)] ? srgb(v) : 130)), 84);
await save('fox-normal', Uint8Array.from(bump, (v, i) => (done[Math.floor(i / 3)] ? Math.round(v * 127 + 128) : 128)), 88);

const lite = MeshoptSimplifier.simplifyWithAttributes(low.i, low.p, 3, low.n, 3, [0.3, 0.3, 0.3], null, 2600 * 3, 0.2, ['Permissive'])[0];
const doc = new Document();
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const buffer = doc.createBuffer();
const scene = doc.createScene('fox');
for (const [name, ix] of [['fox_full', low.i], ['fox_lite', lite]] as const) {
  const [map, n] = MeshoptSimplifier.compactMesh(ix);
  const pick = <T extends Float32Array | Int8Array>(from: ArrayLike<number>, w: number, out: T, k = 1): T => {
    for (let i = 0; i < map.length; i++) if (map[i] !== 0xffffffff) for (let c = 0; c < w; c++) out[map[i]! * w + c] = k === 1 ? from[i * w + c]! : Math.round(from[i * w + c]! * k);
    return out;
  };
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pick(low.p, 3, new Float32Array(n * 3))).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(pick(low.n, 3, new Int8Array(n * 3), 127)).setNormalized(true).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(pick(low.uv, 2, new Float32Array(n * 2))).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(ix)).setBuffer(buffer));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  console.log(name, ix.length / 3, 'triangles');
}
const glb = await new NodeIO().registerExtensions([KHRMeshQuantization, EXTMeshoptCompression]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).writeBinary(doc);
writeFileSync(new URL('../client/public/models/fox.glb', import.meta.url), glb);
