/**
 * Builds the sanctuary's architecture: client/public/models/sanctuary.glb
 *   node --import ./tools/resolve.mjs tools/build-sanctuary.ts
 */
import { writeFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { BufferAttribute, BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { createRng } from '../shared/src/math.ts';
import {
  BRIDGE, GARDEN_BRIDGES, LEVEL, PLAZA, RAILS, SAKURA, STAIRS, TERRACES, UV_RANGE, WALKS, bridgeY,
} from '../shared/src/sanctuary.ts';
import { village } from './village-models.ts';
import { heightAt } from '../shared/src/terrain.ts';
import {
  HUE, Model, ashlar, carved, coarse, cuspedGable, dormer, flagstone, flight, gableRoof, gold, lattice, palaceRoof, plaster, post, railing,
  skirtRoof, stoneBase, storey, timber, timberHall, windowPane, type Kit, type V,
} from './kit.ts';

const models: Record<string, () => Model> = {
  /** Five storeys over a flared stone base. */
  keep() {
    const m = new Model();
    m.at(0, 0, 0, 0, () => keep(m), 1.28, 1.28, 1.28);
    return m;
  },

  /** Ceremonial gate: an open passage below a great cusped gable. */
  gate() {
    const m = new Model();
    for (const s of [-1, 1]) {
      m.at(s * 9.1, 0, 0, 0, () => {
        m.big.box(0, 0.35, 0, 10.4, 0.9, 10.2, carved, HUE.pale, 3);
        timberHall(m, { hw: 4.9, hd: 4.7, y: 0.8, h: 5.4, bays: [3, 3], walls: 0.5, posts: 0.26 });
      });
    }
    for (const x of [-4, 4]) for (const z of [-5.6, 5.6]) {
      post(m.big, x, 0, z, 6.6, 0.42, HUE.red, 12);
      m.big.box(x, 0.3, z, 1.3, 0.7, 1.3, carved, HUE.pale);
      m.fine.box(x, 5.4, z, 1, 0.26, 1, gold, HUE.gold, Infinity, '');
    }
    m.big.box(0, 6.7, 0, 30, 0.9, 11.6, timber, HUE.red, 3, '');
    m.fine.box(0, 7.3, 5.9, 30, 0.2, 0.2, gold, HUE.gold, 4);
    m.big.box(0, 5.9, 5.7, 8.6, 0.7, 0.5, timber, HUE.deep, 2, '');
    m.big.box(0, 5.85, 6.02, 3.4, 1.15, 0.16, timber, HUE.dark, Infinity, '');
    for (const y of [5.3, 6.4]) m.big.box(0, y, 6.08, 3.7, 0.12, 0.2, gold, HUE.gold, Infinity, '');
    skirtRoof(m, { w: 18, d: 9.4, iw: 13.2, id: 5.2, y: 7.2, rise: 2, lift: 1.1 });
    storey(m, { hw: 13, hd: 5, y: 8.8, h: 3.1, panes: [8, 3], pw: 1.7, ph: 1.4, studs: HUE.red });
    palaceRoof(m, { w: 16.6, d: 8.6, y: 11.7, rise: 5, lift: 1.2, crest: 1.2 });
    cuspedGable(m, { x: 0, y: 7.5, z: 11.2, half: 7, rise: 2.7, deep: 6.2 });
    for (const x of [-5.6, 5.6]) { post(m.big, x, 0, 9.4, 7.3, 0.36, HUE.red, 12); m.big.box(x, 0.3, 9.4, 1.2, 0.7, 1.2, carved, HUE.pale); }
    m.big.box(0, 7.1, 9.4, 12.4, 0.5, 0.5, timber, HUE.red, 2, '');
    return m;
  },

  wing() {
    const m = new Model();
    stoneBase(m, 13.8, 9.8, -1, 3.4, 1.2);
    storey(m, { hw: 11.4, hd: 7.4, y: 3.5, h: 4.6, panes: [6, 4], studs: HUE.red });
    skirtRoof(m, { w: 14.6, d: 10.4, iw: 8.6, id: 5.2, y: 8, rise: 2.9, lift: 1.1 });
    dormer(m, 0, 8.5, 9.8, 4.2, 2.9, 5);
    storey(m, { hw: 8.7, hd: 5.3, y: 10.5, h: 3.8, panes: [5, 3], studs: HUE.red });
    palaceRoof(m, { w: 11.8, d: 8.2, y: 14.2, rise: 4.8, lift: 1.1, crest: 1 });
    return m;
  },

  turret() {
    const m = new Model();
    stoneBase(m, 6, 6, -1, 4, 0.9);
    storey(m, { hw: 4.5, hd: 4.5, y: 4.1, h: 3.9, panes: [3, 3], pw: 1.3 });
    skirtRoof(m, { w: 7, d: 7, iw: 3.4, id: 3.4, y: 7.9, rise: 2, lift: 0.9 });
    storey(m, { hw: 3.5, hd: 3.5, y: 9.6, h: 3.2, panes: [2, 2], pw: 1.3 });
    palaceRoof(m, { w: 5.9, d: 5.9, y: 12.7, rise: 3.8, lift: 0.9, crest: 0.8 });
    return m;
  },

  /** Long lit gallery on the first terrace. */
  gallery() {
    const m = new Model();
    m.big.box(0, 0.1, 0, 38.6, 0.9, 7.6, carved, HUE.pale, 4);
    timberHall(m, { hw: 18.6, hd: 3.3, y: 0.5, h: 3.9, bays: [12, 2], walls: 0.9, posts: 0.19 });
    palaceRoof(m, { w: 20.6, d: 5.3, y: 4.3, rise: 3, lift: 0.8 });
    return m;
  },

  /** Lakeside pavilion: open on every side, lanterns under the eaves. */
  pavilion() {
    const m = new Model();
    m.big.box(0, 0.15, 0, 18.2, 1.9, 12.2, carved, HUE.pale, 3);
    m.big.box(0, 0.75 + 0.35, 0, 17.4, 0.12, 11.4, timber, HUE.wood, 3);
    m.big.box(0, -0.15, 6.9, 4, 1.1, 2, carved, HUE.stone);
    timberHall(m, { hw: 7.6, hd: 4.6, y: 1.1, h: 4.1, bays: [4, 3], posts: 0.22 });
    for (let i = 0; i < 4; i++) windowPane(m, -5.7 + i * 3.8, 3.1, -4.5, 3.4, 2.6, HUE.red);
    for (const s of [-1, 1]) m.at(0, 0, 0, (s * Math.PI) / 2, () => { for (const x of [-3, 3]) windowPane(m, x, 3.1, 7.5, 2.7, 2.6, HUE.red); });
    const r = (a: V, b: V) => railing(m, a, b, 0.95, 1.3);
    r([-8.4, 1.15, 5.5], [-2.2, 1.15, 5.5]);
    r([2.2, 1.15, 5.5], [8.4, 1.15, 5.5]);
    for (const s of [-1, 1]) r([s * 8.4, 1.15, 5.5], [s * 8.4, 1.15, -5.5]);
    r([-8.4, 1.15, -5.5], [8.4, 1.15, -5.5]);
    skirtRoof(m, { w: 10.6, d: 7.6, iw: 2.2, id: 0.4, y: 5.1, rise: 3.7, lift: 1 });
    m.big.box(0, 8.95, 0, 4.8, 0.5, 0.8, timber, HUE.ridge);
    for (const s of [-1, 1]) m.big.lathe(s * 2.2, 0, [[0.34, 9.1], [0.5, 9.5], [0.22, 9.9], [0, 10.5]], 8, gold, HUE.gold);
    for (const x of [-6, 0, 6]) for (const z of [-5.4, 5.4]) hanging(m, x, 4.6, z);
    return m;
  },

  teahouse() {
    const m = new Model();
    m.big.box(0, 0, 0, 14, 1.3, 10, carved, HUE.stone, 3);
    m.big.box(0, 0.7, 0, 13, 0.14, 9, timber, HUE.wood, 3);
    timberHall(m, { hw: 6, hd: 4, y: 0.7, h: 3.2, bays: [5, 3], walls: 1, posts: 0.14 });
    palaceRoof(m, { w: 8, d: 6, y: 3.9, rise: 4, lift: 0.5, hex: HUE.thatch });
    for (const x of [-4.8, 4.8]) hanging(m, x, 3.4, 4.6);
    return m;
  },

  shrine() {
    const m = new Model();
    stoneBase(m, 2.9, 2.6, -1, 1, 0.3);
    timberHall(m, { hw: 1.8, hd: 1.5, y: 1.1, h: 2.5, bays: [2, 2], walls: 0.25, posts: 0.13 });
    gableRoof(m, { hw: 2.7, d: 2.7, y: 3.5, rise: 2, crest: 0.45 });
    for (let i = 0; i < 4; i++) m.big.box(0, 0.15 + i * 0.27 - 0.3, 3.7 - i * 0.34, 2.2, 0.5, 0.36, carved, HUE.pale);
    hanging(m, -1.4, 3.2, 2.1);
    hanging(m, 1.4, 3.2, 2.1);
    return m;
  },

  /** Great red entrance arch. */
  torii() {
    const m = new Model();
    for (const s of [-1, 1]) {
      m.big.beam([s * 5.2, -0.6, 0], [s * 4.7, 8.3, 0], 0.8, 0.8, timber, HUE.red);
      m.big.box(s * 5.15, 0.35, 0, 1.3, 1.3, 1.3, timber, HUE.cap);
    }
    m.big.box(0, 6.7, 0, 12.4, 0.62, 0.5, timber, HUE.red, 3, '');
    const curve = (t: number): number => 8.3 + 0.9 * t * t;
    for (let i = 0; i < 10; i++) {
      const [a, b] = [(i / 10) * 2 - 1, ((i + 1) / 10) * 2 - 1];
      m.big.beam([a * 7, curve(a), 0], [b * 7, curve(b), 0], 0.9, 0.6, timber, HUE.red);
      m.big.beam([a * 7.4, curve(a) + 0.5, 0], [b * 7.4, curve(b) + 0.5, 0], 1.2, 0.42, timber, HUE.cap);
    }
    m.big.box(0, 7.5, 0, 1.5, 1.2, 0.5, timber, HUE.dark, Infinity, '');
    for (const y of [6.95, 8.05]) m.big.box(0, y, 0, 1.7, 0.1, 0.6, gold, HUE.gold, Infinity, '');
    return m;
  },

  /** Retaining walls, parapets and stairs, in sanctuary coordinates. */
  walls() {
    const m = new Model();
    TERRACES.forEach((t, i) => {
      const st = STAIRS[i]!;
      const foot = i ? LEVEL.court - 0.6 : LEVEL.garden - 1.5;
      const face = (a: number, b: number, z: number, side = 0) => m.big.patch(
        (u, v) => [a + (b - a) * u, foot + (t.y - foot) * v, z + 0.9 * (1 - v) ** 1.8], Math.max(1, Math.round(Math.abs(b - a) / 2)), 5,
        (u, v) => [a + (b - a) * u + side * 40, (t.y - foot) * v], ashlar, HUE.stone);
      face(-t.hx, -st.hw, t.front);
      face(st.hw, t.hx, t.front);
      for (const s of [-1, 1]) {
        m.at(0, 0, 0, (s * Math.PI) / 2, () => face(...(s > 0 ? [-t.front, -t.back] : [t.back, t.front]) as [number, number], t.hx, s));
        // Terrace edge paving hides the seam with the ground behind it.
        const top = (x0: number, x1: number, z0: number, z1: number) => m.big.quad([x0, t.y + 0.05, z1], [x1, t.y + 0.05, z1], [x1, t.y + 0.05, z0], [x0, t.y + 0.05, z0], flagstone, HUE.pale, 4, x0, z0);
        if (s < 0) { top(-t.hx, -st.hw, t.front - 6, t.front); top(-t.hx, -t.hx + 6, t.back, t.front - 6); }
        else { top(st.hw, t.hx, t.front - 6, t.front); top(t.hx - 6, t.hx, t.back, t.front - 6); }
        const [p0, p1] = s < 0 ? [-t.hx, -st.hw - 0.6] : [st.hw + 0.6, t.hx];
        m.big.box((p0 + p1) / 2, t.y + 0.5, t.front - 0.6, p1 - p0, 1, 0.55, plaster, HUE.plaster, 3);
        m.at(0, 0, t.front - 0.6, 0, () => gableRoof(m, { hw: (p1 - p0) / 2, d: 0.62, y: t.y + 1, rise: 0.42 }), 1, 1, 1);
      }
      m.big.quad([-st.hw, t.y + 0.05, t.front + 0.2], [st.hw, t.y + 0.05, t.front + 0.2], [st.hw, t.y + 0.05, t.front - 6], [-st.hw, t.y + 0.05, t.front - 6], flagstone, HUE.pale, 4);
      flight(m, st.x, st.hw, st.z0, st.y0, st.z1, st.y1);
    });
    const s = STAIRS[2];
    flight(m, s.x, s.hw, s.z0, s.y0, s.z1, s.y1);
    // Ceremonial ways across both courts.
    for (const [hw, z0, z1, y] of [[5, -42, -24, LEVEL.court], [4, -62, -47, LEVEL.castle], [26, -63, -56.5, LEVEL.castle]] as const) {
      m.big.quad([-hw, y + 0.07, z1], [hw, y + 0.07, z1], [hw, y + 0.07, z0], [-hw, y + 0.07, z0], flagstone, HUE.pale, 4);
    }
    return m;
  },

  /** Paving draped over the ground, with a raised plaza, in sanctuary coordinates. */
  paving() {
    const m = new Model();
    const y = PLAZA.y + 0.12;
    m.big.quad([-PLAZA.hx, y, PLAZA.z1], [PLAZA.hx, y, PLAZA.z1], [PLAZA.hx, y, PLAZA.z0], [-PLAZA.hx, y, PLAZA.z0], flagstone, HUE.pale, 4);
    for (const [x, z, w, d] of [[0, PLAZA.z0, PLAZA.hx * 2 + 0.8, 0.8], [0, PLAZA.z1, PLAZA.hx * 2 + 0.8, 0.8], [-PLAZA.hx, 89, 0.8, 34], [PLAZA.hx, 89, 0.8, 34]] as const) {
      m.big.box(x, y - 0.3, z, w, 0.72, d, carved, HUE.stone, 4);
    }
    // Planters for the two great trees.
    for (const [x, z] of [[-25.5, 95], [25.5, 95]] as const) m.big.lathe(x, z, [[2.9, y - 0.1], [2.8, y + 0.5], [2.3, y + 0.5], [2.3, y + 0.25], [0, y + 0.3]], 20, carved, HUE.stone);
    for (const w of WALKS) {
      let run = 0;
      for (let i = 0; i < w.at.length - 1; i++) {
        const [ax, az] = w.at[i]!;
        const [bx, bz] = w.at[i + 1]!;
        const len = Math.hypot(bx - ax, bz - az);
        const side = (k: number): [number, number] => {
          // Mitred joints: average the directions that meet here.
          const p = w.at[Math.max(0, k - 1)]!;
          const q = w.at[k]!;
          const r = w.at[Math.min(w.at.length - 1, k + 1)]!;
          const u = [q[0] - p[0], q[1] - p[1]];
          const v = [r[0] - q[0], r[1] - q[1]];
          const lu = Math.hypot(u[0]!, u[1]!) || 1;
          const lv = Math.hypot(v[0]!, v[1]!) || 1;
          const d = [u[0]! / lu + v[0]! / lv, u[1]! / lu + v[1]! / lv];
          const l = Math.hypot(d[0]!, d[1]!);
          return [-d[1]! / l, d[0]! / l];
        };
        const [s0, s1] = [side(i), side(i + 1)];
        const start = run;
        // Bridges carry the path over the streams.
        const gaps = GARDEN_BRIDGES.flatMap((b): [number, number][] => {
          const t = ((b.x - ax) * (bx - ax) + (b.z - az) * (bz - az)) / (len * len);
          const aside = Math.hypot(b.x - ax - (bx - ax) * t, b.z - az - (bz - az) * t);
          const half = (Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]) / 2 - 0.12) / len;
          return aside < 0.6 && t > 0 && t < 1 ? [[t - half, t + half]] : [];
        });
        const parts: [number, number][] = gaps.length ? [[0, gaps[0]![0]], [gaps[0]![1], 1]] : [[0, 1]];
        // Finer slabs where the walk climbs, or the facets of the ground would show through.
        const fine = gaps.length > 0 || Math.abs(ground(ax, az) - ground(bx, bz)) > 1;
        for (const [from, to] of parts) m.big.patch((k, v) => {
          const u = from + (to - from) * k;
          const off = (v - 0.5) * 2 * w.hw;
          const x = ax + (bx - ax) * u + (s0[0] + (s1[0] - s0[0]) * u) * -off;
          const z = az + (bz - az) * u + (s0[1] + (s1[1] - s0[1]) * u) * -off;
          // Kerbs lift the slabs clear of the turf where the ground breaks away to a stream.
          const edge = Math.min(...GARDEN_BRIDGES.flatMap((b) => [Math.hypot(x - b.a[0], z - b.a[1]), Math.hypot(x - b.b[0], z - b.b[1])]));
          return [x, ground(x, z) + (fine ? 0.1 : 0.06) + 0.06 * Math.max(0, 1 - Math.max(0, edge - 1.2) / 3), z];
        }, Math.max(2, Math.ceil(len * (to - from) * (fine ? 3 : 1))), fine ? 8 : 4, (k, v) => [start + len * (from + (to - from) * k), (v - 0.5) * 2 * w.hw], flagstone, HUE.stone);
        run += len;
      }
    }
    return m;
  },

  bridge() {
    const m = new Model();
    const { x0, x1, hw } = BRIDGE;
    const n = 26;
    const at = (i: number): number => x0 + ((x1 - x0) * i) / n;
    for (let i = 0; i < n; i++) {
      const [a, b] = [at(i), at(i + 1)];
      const [ya, yb] = [bridgeY(a), bridgeY(b)];
      m.big.quad([a, ya, hw], [b, yb, hw], [b, yb, -hw], [a, ya, -hw], timber, i % 2 ? '#93382a' : '#8a3226', 1.5, 0, a);
      m.big.quad([a, ya - 0.35, -hw], [b, yb - 0.35, -hw], [b, yb - 0.35, hw], [a, ya - 0.35, hw], timber, HUE.deep);
      for (const s of [-1, 1]) {
        m.big.beam([a, ya - 0.22, s * hw], [b, yb - 0.22, s * hw], 0.24, 0.62, timber, HUE.red);
        m.big.beam([a, ya + 1.06, s * hw], [b, yb + 1.06, s * hw], 0.17, 0.15, timber, HUE.red);
        m.big.beam([a, ya + 0.62, s * hw], [b, yb + 0.62, s * hw], 0.1, 0.12, timber, HUE.red);
        m.fine.beam([a, ya + 0.28, s * hw], [b, yb + 0.28, s * hw], 0.1, 0.1, timber, HUE.red);
        if (i % 2 === 0) m.fine.box(a, ya + 0.5, s * hw, 0.16, 1.1, 0.16, timber, HUE.red);
        if (i % 6 === 0 || i === n - 1) {
          const x = i === n - 1 ? b : a;
          const y = bridgeY(x);
          m.big.box(x, y + 0.62, s * hw, 0.3, 1.5, 0.3, timber, HUE.red);
          m.big.lathe(x, s * hw, [[0.2, y + 1.36], [0.25, y + 1.5], [0.2, y + 1.72], [0.07, y + 1.82], [0, y + 2]], 8, gold, HUE.gold);
        }
        if (i % 7 === 5) m.big.box(a, -4, s * (hw - 0.25), 0.36, (ya + 4) * 2 - 0.5, 0.36, timber, HUE.deep, 3);
      }
    }
    return m;
  },

  /** Low railings at the water's edge, in sanctuary coordinates. */
  rails() {
    const m = new Model();
    for (const [ax, az, bx, bz] of RAILS) {
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.round(len / 5));
      for (let i = 0; i <= n; i++) {
        const P = (t: number): V => { const x = ax + (bx - ax) * t; const z = az + (bz - az) * t; return [x, ground(x, z) + 0.1, z]; };
        const p = P(i / n);
        m.big.box(p[0], p[1] + 0.55, p[2], 0.42, 1.35, 0.42, timber, HUE.red);
        m.big.box(p[0], p[1] + 1.33, p[2], 0.5, 0.26, 0.5, timber, HUE.cap);
        m.big.lathe(p[0], p[2], [[0.3, p[1] + 1.46], [0.12, p[1] + 1.66], [0, p[1] + 1.68]], 4, timber, HUE.cap, Math.PI / 4);
        if (i < n) railing(m, p, P((i + 1) / n), 0.95, 2.5, HUE.red, false);
      }
    }
    return m;
  },

  /** Red timber lantern with four lit windows, 2.9 m tall. */
  lamp() {
    const m = new Model();
    const k = m.big;
    k.box(0, 0.12, 0, 1.15, 0.26, 1.15, carved, HUE.cap);
    k.box(0, 0.42, 0, 0.62, 0.36, 0.62, carved, HUE.cap);
    k.box(0, 0.92, 0, 0.5, 0.7, 0.5, timber, HUE.red);
    k.box(0, 1.3, 0, 1.12, 0.1, 1.12, timber, HUE.red, Infinity, '');
    lampBox(m, 0, 1.36, 0, 0.42, 0.78);
    m.at(0, 0, 0, 0, () => skirtRoof(m, { w: 0.92, d: 0.92, iw: 0.1, id: 0.1, y: 2.3, rise: 0.5, lift: 0.14, bulk: 0.2 }), 1, 1, 1);
    k.lathe(0, 0, [[0.12, 2.78], [0.17, 2.88], [0.1, 3], [0, 3.12]], 6, gold, HUE.gold);
    return m;
  },

  /** Carved stone garden lantern, 2.1 m tall. */
  toro() {
    const m = new Model();
    const k = m.big;
    k.lathe(0, 0, [[0.52, -0.3], [0.52, 0.14], [0.34, 0.26], [0.17, 0.34], [0.15, 1], [0.34, 1.14], [0.44, 1.2], [0.44, 1.28], [0, 1.28]], 6, carved, HUE.stone);
    for (let i = 0; i < 6; i++) k.at(0, 0, 0, (i * Math.PI) / 3, () => {
      if (i % 2 === 0) k.quad([-0.13, 1.3, 0.25], [0.13, 1.3, 0.25], [0.13, 1.6, 0.25], [-0.13, 1.6, 0.25], lattice, HUE.paper);
      k.box(0.145, 1.45, 0.24, 0.07, 0.36, 0.07, carved, HUE.stone);
    });
    k.lathe(0, 0, [[0.3, 1.6], [0.7, 1.62], [0.68, 1.72], [0.34, 1.9], [0.13, 1.98], [0.16, 2.08], [0.1, 2.2], [0, 2.28]], 6, carved, HUE.stone);
    return m;
  },

  /** Plinth under a guardian of size 1; its top is at 4 m. */
  plinth() {
    const m = new Model();
    const k = m.big;
    k.box(0, 0.1, 0, 10.2, 1.6, 10.2, carved, HUE.stone, 2);
    k.box(0, 1.1, 0, 9.5, 0.4, 9.5, carved, HUE.pale, 2);
    k.box(0, 2.2, 0, 8.4, 1.9, 8.4, carved, HUE.stone, 1.5);
    k.box(0, 3.3, 0, 9.1, 0.36, 9.1, carved, HUE.pale, 2, '');
    k.box(0, 3.72, 0, 8.7, 0.56, 8.7, carved, HUE.stone, 2);
    for (let s = 0; s < 4; s++) m.at(0, 0, 0, (s * Math.PI) / 2, () => {
      for (const y of [1.55, 2.95]) k.box(0, y, 4.24, 7.9, 0.12, 0.1, gold, HUE.gold, 2, '');
      for (const x of [-2, 2]) {
        for (const d of [-1, 1]) k.box(x + d * 1.78, 2.25, 4.24, 0.1, 1.3, 0.1, gold, HUE.gold);
        // Scrolling vines in gilded relief.
        for (const d of [-1, 1]) {
          const spiral = (t: number): V => { const a = t * 9; const r = 0.52 * (1 - t * 0.8); return [x + d * (0.8 - Math.cos(a) * r), 2.25 + Math.sin(a) * r, 4.27]; };
          for (let i = 0; i < 16; i++) m.fine.beam(spiral(i / 16), spiral((i + 1) / 16), 0.09, 0.09, gold, HUE.gold);
        }
        k.at(x, 2.25, 4.24, 0, () => k.lathe(0, 0, [[0, -0.42], [0.36, -0.1], [0.36, 0.1], [0, 0.42]], 5, gold, HUE.gold), 1, 1, 0.3);
      }
    });
    return m;
  },

  /** Unit-height mast; the silk itself is animated in the game. */
  mast() {
    const m = new Model();
    m.big.box(0, 0.1, 0, 0.8, 0.5, 0.8, carved, HUE.stone);
    post(m.big, 0, 0, 0, 9, 0.09, HUE.dark, 6);
    m.big.box(0.55, 8.6, 0, 1.9, 0.1, 0.1, timber, HUE.dark);
    m.big.lathe(0, 0, [[0.14, 9], [0.2, 9.14], [0, 9.5]], 6, gold, HUE.gold);
    return m;
  },
};

/** Five storeys over a flared stone base. */
function keep(m: Model): void {
  stoneBase(m, 23, 20.5, -1, 5, 2.4);
  // Flying skirts between storeys, each tier smaller than the last.
  const tiers = [
    { hw: 18.2, hd: 15.2, h: 5.2, panes: [7, 6], eave: 3.6, rise: 3.1 },
    { hw: 15, hd: 12.2, h: 4.9, panes: [6, 5], eave: 3.3, rise: 2.9 },
    { hw: 11.8, hd: 9.5, h: 4.5, panes: [5, 4], eave: 3, rise: 2.6 },
    { hw: 9, hd: 7.2, h: 4.1, panes: [4, 3], eave: 2.7, rise: 2.3 },
    { hw: 6.6, hd: 5.2, h: 4.2, panes: [3, 3], eave: 2.6, rise: 5.2 },
  ] as const;
  let y = 5.2;
  tiers.forEach((t, i) => {
    storey(m, { hw: t.hw, hd: t.hd, y, h: t.h, panes: [t.panes[0], t.panes[1]], pw: 1.9 });
    const top = y + t.h;
    const next = tiers[i + 1];
    if (next) {
      skirtRoof(m, { w: t.hw + t.eave, d: t.hd + t.eave, iw: next.hw - 0.1, id: next.hd - 0.1, y: top - 0.1, rise: t.rise, lift: 1.15 });
      const half = [6.4, 4.1, 5, 3][i]!;
      for (const turn of [0, Math.PI]) {
        m.at(0, 0, 0, turn, () => {
          if (i === 1) for (const s of [-1, 1]) dormer(m, s * 6.6, top + 0.35, t.hd + t.eave - 0.5, half, half * 0.72, 5.6);
          else if (i === 2 && turn === 0) cuspedGable(m, { x: 0, y: top + 0.5, z: t.hd + t.eave - 0.2, half: 4.4, rise: 1.7, deep: 5 });
          else dormer(m, 0, top + 0.35, t.hd + t.eave - 0.5, half, half * 0.72, 6);
        });
      }
      for (const turn of [Math.PI / 2, -Math.PI / 2]) {
        m.at(0, 0, 0, turn, () => dormer(m, 0, top + 0.35, t.hw + t.eave - 0.5, half * 0.8, half * 0.6, 5.4));
      }
      y = top + t.rise - 0.35;
    } else {
      // A red gallery runs round the top room.
      const [a, b] = [t.hw + 1.5, t.hd + 1.5];
      m.big.box(0, y + 0.05, 0, a * 2, 0.24, b * 2, timber, HUE.deep, 3, '');
      for (const [p, q] of [[[-a, b], [a, b]], [[a, b], [a, -b]], [[a, -b], [-a, -b]], [[-a, -b], [-a, b]]] as const) {
        railing(m, [p[0], y + 0.15, p[1]], [q[0], y + 0.15, q[1]], 1.05, 1.5);
      }
      palaceRoof(m, { w: t.hw + t.eave + 0.6, d: t.hd + t.eave + 0.6, y: top - 0.1, rise: t.rise, lift: 1.3, crest: 1.25 });
    }
  });
  // Doors at the head of the steps.
  m.big.box(0, 3.3, 18.2, 7.4, 4.6, 3.4, timber, HUE.deep, 2);
  for (const x of [-2.2, 0, 2.2]) windowPane(m, x, 3.2, 19.9, 1.9, 3.2, HUE.red);
  for (const x of [-3.5, 3.5]) post(m.big, x, 0.9, 21.2, 4.7, 0.3);
  cuspedGable(m, { x: 0, y: 5.4, z: 22.4, half: 5.2, rise: 1.9, deep: 5 });
}

function lampBox(m: Model, x: number, y: number, z: number, r: number, h: number): void {
  for (let s = 0; s < 4; s++) m.at(x, y, z, (s * Math.PI) / 2, () => {
    m.big.quad([-r, 0, r], [r, 0, r], [r, h, r], [-r, h, r], lattice, HUE.paper, Infinity, 0.07, 0.07);
    m.big.box(r, h / 2, r, 0.12, h, 0.12, timber, HUE.red);
    for (const v of [0.04, h - 0.04]) m.big.box(0, v, r, r * 2, 0.09, 0.1, timber, HUE.red, Infinity, '');
  });
}

function hanging(m: Model, x: number, y: number, z: number): void {
  m.fine.box(x, y + 0.1, z, 0.04, 0.8, 0.04, timber, HUE.cap);
  m.big.lathe(x, z, [[0.16, y - 0.92], [0.34, y - 0.72], [0.36, y - 0.5], [0.16, y - 0.3]], 8, lattice, HUE.paper);
  m.fine.lathe(x, z, [[0, y - 1], [0.17, y - 1], [0.17, y - 0.9]], 8, timber, HUE.cap);
  m.fine.lathe(x, z, [[0.17, y - 0.32], [0.17, y - 0.24], [0, y - 0.24]], 8, timber, HUE.cap);
}

/** Height of the finest drawn ground mesh (2 m grid), so paving never sinks into its facets. */
function ground(x: number, z: number): number {
  const [wx, wz] = [(SAKURA.x - x) / 2, (SAKURA.z - z) / 2];
  const [gx, gz] = [Math.floor(wx), Math.floor(wz)];
  const [u, v] = [wx - gx, wz - gz];
  const h = (i: number, j: number) => heightAt((gx + i) * 2, (gz + j) * 2);
  return u + v <= 1 ? h(0, 0) * (1 - u - v) + h(1, 0) * u + h(0, 1) * v : h(1, 1) * (u + v - 1) + h(1, 0) * (1 - v) + h(0, 1) * (1 - u);
}

/** Share of open sky above each vertex, against the model itself and the ground. */
function occlusion(kits: Kit[], floor: boolean): Uint8Array[] {
  const pos = kits.flatMap((k) => k.pos);
  const idx: number[] = [];
  let base = 0;
  for (const k of kits) { for (const i of k.idx) idx.push(i + base); base += k.count; }
  if (floor) {
    const n = pos.length / 3;
    pos.push(-90, 0, -90, 90, 0, -90, 90, 0, 90, -90, 0, 90);
    idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
  }
  const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)).setIndex(idx);
  const bvh = new MeshBVH(g);
  const rng = createRng(4);
  const rays = Array.from({ length: 40 }, () => {
    const z = Math.sqrt(rng());
    const a = rng() * 6.283;
    const r = Math.sqrt(1 - z * z);
    return new Vector3(Math.cos(a) * r, Math.sin(a) * r, z);
  });
  const ray = new Ray();
  const [n, s, t] = [new Vector3(), new Vector3(), new Vector3()];
  return kits.map((k) => {
    const out = new Uint8Array(k.count);
    for (let i = 0; i < k.count; i++) {
      n.fromArray(k.nor, i * 3);
      s.set(0, 1, 0);
      if (Math.abs(n.y) > 0.9) s.set(1, 0, 0);
      s.cross(n).normalize();
      t.crossVectors(n, s);
      let open = 0;
      for (const r of rays) {
        ray.direction.set(0, 0, 0).addScaledVector(s, r.x).addScaledVector(t, r.y).addScaledVector(n, r.z);
        ray.origin.fromArray(k.pos, i * 3).addScaledVector(n, 0.06);
        const hit = bvh.raycastFirst(ray, DoubleSide);
        open += hit ? Math.min(1, hit.distance / 9) ** 0.7 : 1;
      }
      out[i] = Math.round((open / rays.length) * 255);
    }
    return out;
  });
}

const doc = new Document();
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const buffer = doc.createBuffer();
const scene = doc.createScene('sanctuary');

/**
 * With `distant`, also adds two thinner copies over the same vertices: `_mid` loses only what is smaller
 * than 30 cm, `_far` is a rough quarter of the triangles for the next valley.
 */
function addMesh(name: string, k: Kit, ao: Uint8Array, distant?: string): void {
  const n = k.count;
  const clampShort = (v: number): number => Math.max(-32767, Math.min(32767, Math.round((v / UV_RANGE) * 32767)));
  const acc = (type: 'VEC2' | 'VEC3' | 'VEC4' | 'SCALAR', array: Float32Array | Int8Array | Uint8Array | Int16Array | Uint16Array | Uint32Array, norm = false) =>
    doc.createAccessor().setType(type).setArray(array as never).setNormalized(norm).setBuffer(buffer);
  const color = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    // Square roots keep dark tones precise in 8 bits; the shader squares them again.
    for (let c = 0; c < 3; c++) color[i * 4 + c] = Math.round(Math.sqrt(Math.min(1, k.col[i * 3 + c]!)) * 255);
    color[i * 4 + 3] = ao[i]!;
  }
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', acc('VEC3', new Float32Array(k.pos)))
    .setAttribute('NORMAL', acc('VEC3', Int8Array.from(k.nor, (v) => Math.round(v * 127)), true))
    .setAttribute('TEXCOORD_0', acc('VEC2', Int16Array.from(k.uv, clampShort), true))
    .setAttribute('COLOR_0', acc('VEC4', color, true))
    .setAttribute('_KIND', acc('SCALAR', Uint8Array.from(k.kind)))
    .setIndices(acc('SCALAR', n < 65536 ? new Uint16Array(k.idx) : new Uint32Array(k.idx)));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  if (!distant) return;
  const [all, xyz] = [new Uint32Array(k.idx), new Float32Array(k.pos)];
  const copies = {
    mid: MeshoptSimplifier.simplify(all, xyz, 3, 0, 0.3, ['ErrorAbsolute', 'Prune'])[0],
    far: MeshoptSimplifier.simplifySloppy(all, xyz, 3, null, Math.floor(all.length / 12) * 3, 1)[0],
  };
  for (const [level, few] of Object.entries(copies)) {
    const thin = prim.clone().setIndices(acc('SCALAR', n < 65536 ? new Uint16Array(few) : few));
    scene.addChild(doc.createNode(`${distant}_${level}`).setMesh(doc.createMesh(`${distant}_${level}`).addPrimitive(thin)));
  }
}

/** Models that also get a light copy for distant views, reflections and phones. */
const LIGHT = new Set(['keep', 'gate', 'wing', 'turret', 'gallery', 'pavilion', 'teahouse', 'walls', 'bridge', 'lamp', 'plinth', 'toro', 'pagoda', 'watch', 'manor', 'cottage', 'hut', 'boathouse', 'arches', 'fences']);
await MeshoptSimplifier.ready;
let total = 0;
for (const [name, build] of Object.entries({ ...models, ...village })) {
  const m = build();
  const open = ['walls', 'paving', 'bridge', 'rails', 'arches', 'fences'].includes(name);
  const [big, fine] = occlusion([m.big, m.fine], !open);
  addMesh(name, m.big, big!);
  if (m.fine.count) addMesh(`${name}_fine`, m.fine, fine!);
  if (LIGHT.has(name)) {
    coarse.by = 2.6;
    const l = build();
    coarse.by = 1;
    addMesh(`${name}_lite`, l.big, occlusion([l.big], !open)[0]!, name);
    console.log(' '.repeat(10), 'lite', l.big.idx.length / 3);
  }
  total += (m.big.idx.length + m.fine.idx.length) / 3;
  console.log(name.padEnd(10), 'big', m.big.idx.length / 3, 'fine', m.fine.idx.length / 3);
}
await MeshoptEncoder.ready;
const glb = await new NodeIO().registerExtensions([KHRMeshQuantization, EXTMeshoptCompression])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).writeBinary(doc);
writeFileSync(new URL('../client/public/models/sanctuary.glb', import.meta.url), glb);
console.log(`${total} triangles, ${(glb.byteLength / 1e6).toFixed(2)} MB`);
