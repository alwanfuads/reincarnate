/** Buildings of the river valley; part of client/public/models/sanctuary.glb. */
import { heightAt } from '../shared/src/terrain.ts';
import { SAKURA, archY } from '../shared/src/sanctuary.ts';
import { ARCHES, PALISADES, RING, fenceRuns } from '../shared/src/river-valley.ts';
import { HUE, Model, carved, gableRoof, gold, palaceRoof, plaster, post, railing, skirtRoof, stoneBase, storey, timber, timberHall, windowPane, type V } from './kit.ts';

const ROOF_RED = '#8e3a2a';
const ROOF_GREEN = '#4f7258';
const THATCH = '#8a7146';
const LOG = '#57483a';
const ground = (x: number, z: number): number => heightAt(SAKURA.x - x, SAKURA.z - z);

const hall = (hw: number, hd: number, roof: string) => (): Model => {
  const m = new Model();
  m.big.box(0, 0.05, 0, hw * 2 + 2.4, 1.1, hd * 2 + 2.4, carved, HUE.stone, 3);
  m.big.box(0, 0.2, hd + 1.7, 3, 0.5, 1.4, carved, HUE.pale);
  timberHall(m, { hw, hd, y: 0.6, h: 3.1, bays: [Math.round(hw / 1.2), 3], walls: 1, posts: 0.16 });
  palaceRoof(m, { w: hw + 1.7, d: hd + 1.7, y: 3.7, rise: hd * 0.75, lift: 0.7, hex: roof });
  return m;
};

export const village: Record<string, () => Model> = {
  /** Six red storeys, each a little narrower, under a gilded spire. */
  pagoda() {
    const m = new Model();
    stoneBase(m, 6.3, 6.3, -2, 1.4, 0.5);
    for (let i = 0; i < 4; i++) m.big.box(0, 0.1 + i * 0.33, 8 - i * 0.42, 3.2, 0.5, 0.44, carved, HUE.pale);
    let y = 1.4;
    for (let i = 0; i < 6; i++) {
      const hw = 4.3 - i * 0.5;
      const h = 3.3 - i * 0.14;
      storey(m, { hw, hd: hw, y, h, panes: [i < 3 ? 3 : 2, i < 3 ? 3 : 2], pw: 1.15 - i * 0.05, studs: HUE.red });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) post(m.big, sx * (hw + 0.5), y, sz * (hw + 0.5), h, 0.17);
      const out = hw + 1.9;
      if (i < 5) skirtRoof(m, { w: out, d: out, iw: hw - 0.55, id: hw - 0.55, y: y + h, rise: 1.5, lift: 0.85, hex: ROOF_RED });
      else skirtRoof(m, { w: out, d: out, iw: 0.3, id: 0.3, y: y + h, rise: 2.6, lift: 0.85, hex: ROOF_RED });
      if (i > 0) for (const a of [0, 1, 2, 3]) m.at(0, 0, 0, (a * Math.PI) / 2, () => railing(m, [-hw - 0.5, y + 0.1, hw + 0.5], [hw + 0.5, y + 0.1, hw + 0.5], 0.75, 1.2));
      y += h + 1.25;
    }
    y += 1.1;
    m.big.lathe(0, 0, [[0.75, y], [0.8, y + 0.4], [0.3, y + 0.7], [0.14, y + 1], [0.14, y + 1.3], [0.5, y + 1.5], [0.14, y + 1.7], [0.42, y + 2.1], [0.12, y + 2.3], [0.32, y + 2.7], [0.1, y + 2.9], [0.22, y + 3.3], [0, y + 4.3]], 8, gold, HUE.gold);
    return m;
  },

  /** Watchtower on splayed legs with a lookout under a red roof. */
  watch() {
    const m = new Model();
    const foot = 2.9;
    const head = 2;
    const top = 8.6;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      m.big.beam([sx * foot, -1.5, sz * foot], [sx * head, top, sz * head], 0.36, 0.36, timber, LOG);
      m.big.box(sx * foot, 0, sz * foot, 0.9, 0.9, 0.9, carved, HUE.stone);
      post(m.big, sx * 2.1, top, sz * 2.1, 2.9, 0.14, HUE.red);
    }
    const w = (y: number): number => foot + ((head - foot) * (y + 1.5)) / (top + 1.5);
    for (let a = 0; a < 4; a++) m.at(0, 0, 0, (a * Math.PI) / 2, () => {
      for (const [y0, y1] of [[0.6, 4.4], [4.4, 8.2]] as const) {
        const [b, t] = [w(y0), w(y1)];
        m.big.beam([-b, y0, b], [t, y1, t], 0.16, 0.16, timber, LOG);
        m.big.beam([b, y0, b], [-t, y1, t], 0.16, 0.16, timber, LOG);
        m.big.beam([-t, y1, t], [t, y1, t], 0.24, 0.24, timber, LOG);
      }
      railing(m, [-2.5, top + 0.25, 2.5], [2.5, top + 0.25, 2.5], 0.95, 1, HUE.red);
    });
    // Ladder.
    for (const s of [-0.35, 0.35]) m.big.beam([s, -0.5, 3.6], [s, top, 2.5], 0.1, 0.1, timber, HUE.wood);
    for (let i = 0; i < 16; i++) m.fine.box(0, 0.2 + i * 0.52, 3.52 - i * 0.063, 0.7, 0.07, 0.07, timber, HUE.wood);
    m.big.box(0, top + 0.1, 0, 5.4, 0.3, 5.4, timber, HUE.wood, 2, '');
    windowPane(m, 0, top + 2.4, 2.05, 1.2, 0.7, HUE.red);
    skirtRoof(m, { w: 3.4, d: 3.4, iw: 0.2, id: 0.2, y: top + 2.9, rise: 2.5, lift: 0.7, hex: ROOF_RED });
    m.big.lathe(0, 0, [[0.34, top + 5.2], [0.4, top + 5.6], [0.12, top + 5.9], [0, top + 6.6]], 6, gold, HUE.gold);
    return m;
  },

  manor: hall(7.4, 4.3, ROOF_GREEN),
  cottage: hall(4, 2.5, ROOF_GREEN),

  /** Farm hut: clay walls under a heavy straw roof. */
  hut() {
    const m = new Model();
    m.big.box(0, 0, 0, 6.4, 0.7, 6.2, carved, HUE.stone, 3);
    m.big.box(0, 1.55, 0, 5, 2.6, 4.6, plaster, '#c9ae86', 1.6);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) post(m.big, sx * 2.5, 0.3, sz * 2.3, 2.6, 0.15, LOG);
    m.big.box(0.9, 1.25, 2.32, 1.15, 1.9, 0.12, timber, HUE.dark);
    windowPane(m, -1.2, 1.7, 2.34, 1, 0.85, HUE.wood);
    gableRoof(m, { hw: 3.5, d: 3.4, y: 2.6, rise: 2.5, crest: 0.5, hex: THATCH });
    return m;
  },

  /** Dock house with a jetty beside it, reaching over the river (+z). */
  boathouse() {
    const m = new Model();
    m.big.box(0, 0.1, 0, 8, 0.3, 8, timber, HUE.wood, 2, '');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.big.box(sx * 3.5, -2, sz * 3.5, 0.34, 4.4, 0.34, timber, LOG);
    timberHall(m, { hw: 2.9, hd: 2.7, y: 0.25, h: 2.7, bays: [3, 2], walls: 1, posts: 0.14 });
    palaceRoof(m, { w: 4.3, d: 4.1, y: 2.9, rise: 2.4, lift: 0.55, hex: ROOF_GREEN });
    // Jetty: its top lies 1.1 m above the water.
    const deck = -2.05;
    for (let i = 0; i < 20; i++) m.big.box(6.2, deck, -0.7 + i * 0.84, 4, 0.14, 0.78, timber, i % 2 ? '#7a5435' : '#6d4a2f', 9, '');
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
      m.big.box(6.2 + s * 2, deck - 1.4, 3 + i * 4, 0.28, 5, 0.28, timber, LOG);
      m.fine.box(6.2 + s * 2, deck + 1.16, 3 + i * 4, 0.36, 0.14, 0.36, timber, HUE.cap);
    }
    return m;
  },

  /** Both arched bridges, in sanctuary coordinates. */
  arches() {
    const m = new Model();
    for (const b of ARCHES) {
      const len = Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]);
      const [dx, dz] = [(b.b[0] - b.a[0]) / len, (b.b[1] - b.a[1]) / len];
      const P = (t: number, s: number, y: number): V => [b.a[0] + dx * len * t - dz * s, archY(b, t) + y, b.a[1] + dz * len * t + dx * s];
      const n = 24;
      for (let i = 0; i < n; i++) {
        const [s, t] = [i / n, (i + 1) / n];
        m.big.quad(P(s, b.hw, 0), P(t, b.hw, 0), P(t, -b.hw, 0), P(s, -b.hw, 0), timber, i % 2 ? '#8a6240' : '#7b5535', 1.5, 0, s * len);
        m.big.quad(P(s, -b.hw, -0.3), P(t, -b.hw, -0.3), P(t, b.hw, -0.3), P(s, b.hw, -0.3), timber, LOG);
        for (const e of [-b.hw, b.hw]) {
          m.big.beam(P(s, e, -0.2), P(t, e, -0.2), 0.24, 0.56, timber, LOG);
          m.big.beam(P(s, e, 1), P(t, e, 1), 0.16, 0.16, timber, LOG);
          m.fine.beam(P(s, e, 0.55), P(t, e, 0.55), 0.1, 0.1, timber, LOG);
          if (i % 3 === 0 || i === n - 1) m.big.beam(P(i === n - 1 ? 1 : s, e, -0.2), P(i === n - 1 ? 1 : s, e, 1.35), 0.24, 0.24, timber, HUE.wood);
          if (i % 6 === 3) { const p = P(s, e * 0.9, -0.3); m.big.beam([p[0], -8, p[2]], p, 0.34, 0.34, timber, LOG); }
        }
      }
    }
    return m;
  },

  /** Palisade, its gate, and the rails of the training ring, in sanctuary coordinates. */
  fences() {
    const m = new Model();
    const walls = fenceRuns();
    for (const run of walls.slice(0, PALISADES.length)) for (let i = 0; i < run.length - 1; i++) {
      const [a, b] = [run[i]!, run[i + 1]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.round(len / 0.62);
      for (let k = 0; k <= n; k++) {
        const x = a[0] + ((b[0] - a[0]) * k) / n;
        const z = a[1] + ((b[1] - a[1]) * k) / n;
        const y = ground(x, z);
        const h = 2.5 + ((k * 0.618) % 1) * 0.35;
        m.big.lathe(x, z, [[0.25, y - 0.5], [0.24, y + h], [0, y + h + 0.5]], 4, timber, k % 2 ? LOG : '#6f4c2e', k);
      }
      for (const up of [0.9, 2]) m.big.beam([a[0], ground(...a) + up, a[1]], [b[0], ground(...b) + up, b[1]], 0.14, 0.2, timber, HUE.wood);
    }
    const [l, r] = [PALISADES[1]!.at(-1)!, PALISADES[2]![0]!];
    const y = ground((l[0] + r[0]) / 2, l[1]);
    const w = (r[0] - l[0]) / 2;
    m.at((l[0] + r[0]) / 2, y, l[1], 0, () => {
      for (const s of [-1, 1]) { post(m.big, s * w, -0.5, 0, 5.3, 0.34, HUE.red); m.big.box(s * w, 0.2, 0, 1, 1, 1, carved, HUE.stone); }
      m.big.box(0, 4.2, 0, w * 2 + 2, 0.42, 0.42, timber, HUE.red, 9, '');
      m.at(0, 0, 0, Math.PI / 2, () => gableRoof(m, { hw: 1.5, d: w + 1.5, y: 4.7, rise: 1.3, crest: 0.4, hex: ROOF_GREEN }));
    });
    const ring = walls.at(-1)!;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!;
      const py = ground(...p);
      m.big.box(p[0], py + 0.55, p[1], 0.24, 1.7, 0.24, timber, LOG);
      if (!i) continue;
      const q = ring[i - 1]!;
      for (const up of [0.55, 1.1]) m.big.beam([q[0], ground(...q) + up, q[1]], [p[0], py + up, p[1]], 0.1, 0.13, timber, HUE.wood);
    }
    // Practice posts.
    for (const [dx, dz] of [[-5, -4], [0, -7], [5, -4]] as const) {
      const [x, z] = [RING.x + dx, RING.z + dz];
      const py = ground(x, z);
      m.big.lathe(x, z, [[0.16, py - 0.3], [0.16, py + 2], [0, py + 2.05]], 6, timber, LOG);
      m.big.beam([x - 0.7, py + 1.4, z], [x + 0.7, py + 1.4, z], 0.13, 0.13, timber, LOG);
    }
    return m;
  },
};
