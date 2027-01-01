/** Building blocks for Japanese palace architecture. Units are metres; a hall's front faces +z. */
import { Color, Matrix4, Vector3 } from 'three';
import { createRng } from '../shared/src/math.ts';
import { SURFACE } from '../shared/src/sanctuary.ts';

export type V = [number, number, number];
const { plaster, tile, timber, ashlar, gold, lattice, flagstone, carved, rafters } = SURFACE;

export const HUE = {
  red: '#a92c1e', deep: '#7c1f17', dark: '#33211a', plaster: '#f1e9dc', slate: '#454c59', ridge: '#343a45', gold: '#e0a53c',
  stone: '#a8a296', pale: '#c4beb2', paper: '#ffcf8a', wood: '#6a4128', thatch: '#4b4a48', cap: '#2b2b30', jade: '#3c5650',
} as const;

/** 1 builds full detail; larger values thin out curves and wall grids for distant copies. */
export const coarse = { by: 1 };

export class Kit {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  kind: number[] = [];
  idx: number[] = [];
  private m = new Matrix4();
  private flipped = false;

  get count(): number { return this.pos.length / 3; }

  /** Runs `f` with its output moved, turned about Y, and optionally mirrored or scaled. */
  at(x: number, y: number, z: number, turn: number, f: () => void, sx = 1, sy = 1, sz = 1): void {
    const old = this.m;
    const was = this.flipped;
    this.m = old.clone().multiply(new Matrix4().makeTranslation(x, y, z)).multiply(new Matrix4().makeRotationY(turn)).multiply(new Matrix4().makeScale(sx, sy, sz));
    this.flipped = was !== (sx * sy * sz < 0);
    f();
    this.m = old;
    this.flipped = was;
  }

  /** Surface patch: `p(u, v)` for u, v in 0..1, counter-clockwise when seen from outside. */
  patch(p: (u: number, v: number) => V, nu: number, nv: number, uv: (u: number, v: number) => [number, number], kind: number, hex: string, shade: (u: number, v: number) => number = () => 1): void {
    nu = Math.max(1, Math.round(nu / coarse.by));
    nv = Math.max(1, Math.round(nv / coarse.by));
    const base = this.count;
    const c = new Color(hex);
    const a = new Vector3();
    const b = new Vector3();
    const n = new Vector3();
    const turn = new Matrix4().copy(this.m).invert().transpose();
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const v = j / nv;
        const e = 0.004;
        const [u0, u1, v0, v1] = [Math.max(0, u - e), Math.min(1, u + e), Math.max(0, v - e), Math.min(1, v + e)];
        const mv = Math.min(Math.max(v, 0.01), 0.99);
        const mu = Math.min(Math.max(u, 0.01), 0.99);
        a.set(...p(u1, mv)).sub(b.set(...p(u0, mv)));
        b.set(...p(mu, v1)).sub(n.set(...p(mu, v0)));
        n.crossVectors(a, b).transformDirection(turn);
        if (this.flipped) n.negate();
        const at = new Vector3(...p(u, v)).applyMatrix4(this.m);
        const s = shade(u, v);
        this.pos.push(at.x, at.y, at.z);
        this.nor.push(n.x, n.y, n.z);
        this.uv.push(...uv(u, v));
        this.col.push(c.r * s, c.g * s, c.b * s);
        this.kind.push(kind);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const k = base + j * (nu + 1) + i;
        const q = [k, k + 1, k + nu + 2, k, k + nu + 2, k + nu + 1];
        if (this.flipped) q.reverse();
        this.idx.push(...q);
      }
    }
  }

  /** Flat quad from four corners in counter-clockwise order; `seg` is the target vertex spacing. */
  quad(a: V, b: V, c: V, d: V, kind: number, hex: string, seg = Infinity, u0 = 0, v0 = 0): void {
    const len = (p: V, q: V) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    const w = Math.max(len(a, b), len(d, c));
    const h = Math.max(len(a, d), len(b, c));
    const mix = (p: V, q: V, t: number): V => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    this.patch((u, v) => mix(mix(a, b, u), mix(d, c, u), v), Math.max(1, Math.ceil(w / seg)), Math.max(1, Math.ceil(h / seg)), (u, v) => [u0 + u * w, v0 + v * h], kind, hex);
  }

  /** Box by centre and full size. `skip` leaves out faces: t(op) b(ottom) l r f(ront) k (back). */
  box(x: number, y: number, z: number, w: number, h: number, d: number, kind: number, hex: string, seg = Infinity, skip = 'b'): void {
    const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2];
    const q = (f: string, a: V, b: V, c: V, e: V, u: number) => { if (!skip.includes(f)) this.quad(a, b, c, e, kind, hex, seg, u, y0); };
    q('f', [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], x0);
    q('k', [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], x0);
    q('r', [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], z0);
    q('l', [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], z0);
    q('t', [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], x0);
    q('b', [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], x0);
  }

  /** Square beam between two points. */
  beam(a: V, b: V, w: number, h: number, kind: number, hex: string): void {
    const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    d.normalize();
    const s = new Vector3(d.z, 0, -d.x);
    if (s.lengthSq() < 1e-6) s.set(1, 0, 0);
    s.normalize().multiplyScalar(w / 2);
    const t = new Vector3().crossVectors(d, s).normalize().multiplyScalar(h / 2);
    const P = (e: V, i: number, j: number): V => [e[0] + s.x * i + t.x * j, e[1] + s.y * i + t.y * j, e[2] + s.z * i + t.z * j];
    const ring: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) {
      const [p, q] = [ring[k]!, ring[(k + 1) % 4]!];
      this.quad(P(a, ...p), P(a, ...q), P(b, ...q), P(b, ...p), kind, hex, Math.max(2, len / 2));
    }
    if (coarse.by > 1) return;
    this.quad(P(a, -1, 1), P(a, 1, 1), P(a, 1, -1), P(a, -1, -1), kind, hex);
    this.quad(P(b, -1, -1), P(b, 1, -1), P(b, 1, 1), P(b, -1, 1), kind, hex);
  }

  /** Turned shape: profile points are [radius, height]. */
  lathe(x: number, z: number, profile: [number, number][], sides: number, kind: number, hex: string, turn = 0): void {
    if (coarse.by > 1) sides = Math.max(4, Math.round(sides * 0.6)) * coarse.by;
    for (let i = 0; i < profile.length - 1; i++) {
      const [r0, y0] = profile[i]!;
      const [r1, y1] = profile[i + 1]!;
      this.patch((u, v) => {
        const a = -u * Math.PI * 2 + turn + Math.PI / 2;
        const r = r0 + (r1 - r0) * v;
        return [x + Math.cos(a) * r, y0 + (y1 - y0) * v, z + Math.sin(a) * r];
      }, sides, 1, (u, v) => [u * 6.28 * Math.max(r0, r1), y0 + (y1 - y0) * v], kind, hex);
    }
  }
}

/** The outline that is always drawn, and trimmings that only matter up close. */
export class Model {
  readonly big = new Kit();
  readonly fine = new Kit();
  at(x: number, y: number, z: number, turn: number, f: () => void, sx = 1, sy = 1, sz = 1): void {
    this.big.at(x, y, z, turn, () => this.fine.at(x, y, z, turn, f, sx, sy, sz), sx, sy, sz);
  }
}

export const post = (k: Kit, x: number, y: number, z: number, h: number, r: number, hex: string = HUE.red, sides = 8): void => {
  k.lathe(x, z, [[r, y], [r, y + h]], sides, timber, hex);
};

interface Skirt { w: number; d: number; iw: number; id: number; y: number; rise: number; lift: number; hex?: string; bulk?: number }

const sag = (v: number): number => v * (0.58 + 0.42 * v);

/** Ring of sweeping roof around a wall: half sizes at the eave (w, d) and at the wall (iw, id). */
export function skirtRoof(m: Model, s: Skirt): void {
  const hex = s.hex ?? HUE.slate;
  // Trim thickness, for small roofs.
  const q = s.bulk ?? 1;
  for (let side = 0; side < 4; side++) {
    const [along, out, ia, io] = side % 2 ? [s.d, s.w, s.id, s.iw] : [s.w, s.d, s.iw, s.id];
    m.at(0, 0, 0, (side * Math.PI) / 2, () => {
      const top = (u: number, v: number): V => {
        const t = u * 2 - 1;
        const flare = Math.abs(t) ** 5 * (1 - v) ** 2;
        return [t * (along + (ia - along) * v) * (1 + flare * 0.025), s.y + s.rise * sag(v) + s.lift * flare, out + (io - out) * v + flare * 0.3 * q];
      };
      const run = Math.hypot(out - io, s.rise);
      const nu = Math.max(8, Math.min(16, Math.round(along / 1.1)));
      m.big.patch(top, nu, 4, (u, v) => [(u * 2 - 1) * (along + (ia - along) * v), v * run], tile, hex);
      const thick = 0.34 * q;
      const low = (u: number, v: number): V => { const p = top(u, v); return [p[0] * 0.995, p[1] - thick * (1 - v * 0.3), p[2] - 0.05 * q]; };
      m.big.patch((u, v) => low(1 - u, v), nu, 2, (u, v) => [(1 - u * 2) * along, v * run], rafters, HUE.deep);
      // Eave edge: a dark row of tile ends above a gilded board.
      const edge = (u: number, v: number): V => { const a = low(u, 0); const b = top(u, 0); return [a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v, a[2] + (b[2] - a[2]) * v + 0.03 * q]; };
      m.big.patch((u, v) => edge(u, v * 0.38), nu, 1, (u, v) => [u * along * 2, v], gold, HUE.gold);
      m.big.patch((u, v) => edge(u, 0.38 + v * 0.62), nu, 1, (u, v) => [u * along * 2, v], timber, HUE.ridge);
      // Hip ridge along the corner, ending in a gilded tip.
      const steps = coarse.by > 1 ? 2 : 4;
      for (let i = 0; i < steps; i++) {
        const a = top(1, i / steps);
        const b = top(1, (i + 1) / steps);
        m.big.beam([a[0], a[1] + 0.1 * q, a[2]], [b[0], b[1] + 0.1 * q, b[2]], 0.42 * q, 0.42 * q, timber, HUE.ridge);
      }
      const e = top(1, 0);
      m.fine.beam([e[0] - 0.1 * q, e[1] + 0.1 * q, e[2] - 0.1 * q], [e[0] + 0.2 * q, e[1] + 0.36 * q, e[2] + 0.2 * q], 0.24 * q, 0.28 * q, gold, HUE.gold);
    });
  }
}

/** Straight-ridged roof along x, with curved slopes; `hw` is half the ridge, `d` the half depth. */
export function gableRoof(m: Model, o: { hw: number; d: number; y: number; rise: number; hex?: string; front?: boolean; crest?: number }): void {
  const { hw, d, y, rise } = o;
  const hex = o.hex ?? HUE.slate;
  const at = (v: number): [number, number] => [d * (1 - v), y + rise * (0.72 * v + 0.28 * v * v)];
  for (const s of [0, Math.PI]) {
    m.at(0, 0, 0, s, () => {
      const run = Math.hypot(d, rise);
      m.big.patch((u, v) => { const [z, h] = at(v); return [(u * 2 - 1) * hw, h, z]; }, Math.max(3, Math.round(hw / 1.6)), 4, (u, v) => [(u * 2 - 1) * hw, v * run], tile, hex);
      m.big.patch((u, v) => { const [z, h] = at(v); return [(1 - u * 2) * hw, h - 0.28, z - 0.05]; }, 3, 2, (u, v) => [u * hw * 2, v * run], rafters, HUE.deep);
      m.big.quad([-hw, y - 0.28, d - 0.05], [hw, y - 0.28, d - 0.05], [hw, y, d], [-hw, y, d], gold, HUE.gold, 3);
    });
  }
  const ends = o.front ? [Math.PI / 2] : [Math.PI / 2, -Math.PI / 2];
  for (const turn of ends) {
    m.at(0, 0, 0, turn, () => {
      // Seen from the gable end: x runs across the roof, +z points outwards.
      const inset = hw - 0.75;
      const n = 6;
      m.big.patch((u, v) => { const t = u * 2 - 1; const [, h] = at(1 - Math.abs(t)); return [t * d * 0.97, y - 0.1 + (h - y) * v, inset]; }, n * 2, 1, (u, v) => [u * d * 2, v * rise], plaster, HUE.plaster);
      for (const s of [-1, 1]) {
        for (let i = 0; i < n; i++) {
          const [z0, h0] = at(i / n);
          const [z1, h1] = at((i + 1) / n);
          m.big.beam([s * z0, h0 - 0.12, hw - 0.1], [s * z1, h1 - 0.12, hw - 0.1], 0.3, 0.5, timber, HUE.cap);
          m.big.beam([s * z0, h0 - 0.36, hw + 0.02], [s * z1, h1 - 0.36, hw + 0.02], 0.2, 0.16, gold, HUE.gold);
        }
        m.fine.beam([s * d * 0.5, y + 0.12, inset + 0.1], [s * d * 0.22, y + rise * 0.42, inset + 0.1], 0.12, 0.16, timber, HUE.dark);
      }
      m.big.box(0, y + 0.12, inset + 0.08, d * 1.9, 0.24, 0.2, timber, HUE.dark);
      m.fine.box(0, y + rise * 0.3, inset + 0.08, 0.2, rise * 0.6, 0.14, timber, HUE.dark);
      // Carved pendant under the ridge.
      const g = Math.min(0.9, rise * 0.24);
      m.big.at(0, y + rise - g * 1.5, hw + 0.06, 0, () => {
        m.big.lathe(0, 0, [[0, -g], [g * 0.5, -g * 0.55], [g * 0.72, 0], [g * 0.45, g * 0.45], [0, g * 0.6]], 6, gold, HUE.gold);
      }, 1, 1, 0.25);
    });
  }
  m.big.box(0, y + rise + 0.18, 0, hw * 2 + 0.1, 0.62, 0.5, timber, HUE.ridge, 4);
  m.big.box(0, y + rise + 0.54, 0, hw * 2 + 0.3, 0.14, 0.62, timber, HUE.cap, 4);
  const c = o.crest ?? 0;
  for (const s of o.front ? [1] : [-1, 1]) {
    m.big.box(s * (hw + 0.1), y + rise + 0.22, 0, 0.16, 0.86, 0.76, gold, HUE.gold);
    if (c > 0) m.at(s * (hw - c * 0.5), y + rise + 0.55, 0, s > 0 ? 0 : Math.PI, () => shachihoko(m, c));
  }
}

/** Gilded carp-dragon that guards a ridge: head down, tail curling into the sky. */
function shachihoko(m: Model, s: number): void {
  if (coarse.by > 1) {
    m.big.beam([0.3 * s, 0, 0], [0.1 * s, 1.9 * s, 0], 0.5 * s, 0.5 * s, gold, HUE.gold);
    return;
  }
  const spine: [number, number, number][] = [[0.42, 0.2, 0.3], [0.2, 0.42, 0.36], [0.02, 0.8, 0.31], [-0.02, 1.2, 0.22], [0.12, 1.55, 0.13], [0.34, 1.85, 0.05]];
  for (let i = 0; i < spine.length - 1; i++) {
    const [x0, y0, r0] = spine[i]!;
    const [x1, y1, r1] = spine[i + 1]!;
    m.big.patch((u, v) => {
      const a = -u * Math.PI * 2;
      const r = (r0 + (r1 - r0) * v) * s;
      const [dx, dy] = [x1 - x0, y1 - y0];
      const l = Math.hypot(dx, dy);
      return [(x0 + dx * v) * s + Math.cos(a) * r * (dy / l), (y0 + dy * v) * s - Math.cos(a) * r * (dx / l), Math.sin(a) * r * 0.8];
    }, 7, 1, (u, v) => [u, v], gold, HUE.gold);
  }
  const fin = (a: V, b: V, c: V) => {
    const k = s;
    const S = (p: V): V => [p[0] * k, p[1] * k, p[2] * k];
    m.big.quad(S(a), S(b), S(c), S(c), gold, HUE.gold);
    m.big.quad(S(b), S(a), S(c), S(c), gold, HUE.gold);
  };
  fin([0.3, 1.7, 0], [0.85, 2.05, 0.12], [0.32, 2.45, 0]);
  fin([0.3, 1.7, 0], [0.1, 2.35, 0], [-0.3, 2.1, -0.1]);
  for (const z of [-1, 1]) fin([0.1, 0.6, z * 0.25], [0.3, 0.95, z * 0.3], [-0.25, 0.9, z * 0.75]);
  fin([-0.28, 0.75, 0], [-0.22, 1.25, 0], [-0.6, 1.2, 0]);
}

/** Hip-and-gable roof, the noblest form. */
export function palaceRoof(m: Model, o: { w: number; d: number; y: number; rise: number; lift: number; crest?: number; hex?: string }): void {
  const id = o.d * 0.56;
  const iw = o.w - (o.d - id) * 0.95;
  skirtRoof(m, { w: o.w, d: o.d, iw, id, y: o.y, rise: o.rise * 0.36, lift: o.lift, hex: o.hex });
  gableRoof(m, { hw: iw + 0.35, d: id + 0.35, y: o.y + o.rise * 0.33, rise: o.rise * 0.67, crest: o.crest, hex: o.hex });
}

/** Triangular dormer facing +z; `half` is its half width, `deep` how far it reaches back. */
export function dormer(m: Model, x: number, y: number, z: number, half: number, rise: number, deep: number): void {
  m.at(x, y, z - deep / 2, -Math.PI / 2, () => gableRoof(m, { hw: deep / 2, d: half, y: 0, rise, front: true }));
}

/** Undulating cusped gable over an entrance, facing +z. */
export function cuspedGable(m: Model, o: { x: number; y: number; z: number; half: number; rise: number; deep: number }): void {
  const f = (t: number): number => o.rise * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, Math.abs(t) * 1.08))) ** 0.85 + 0.28 * Math.abs(t) ** 4;
  m.at(o.x, o.y, o.z, 0, () => {
    const n = 18;
    const line = (t: number, up: number, z: number): V => [t * o.half, f(t) + up, z];
    m.big.patch((u, v) => line(u * 2 - 1, 0, -v * o.deep), n, 3, (u, v) => [v * o.deep, u * o.half * 2.4], tile, HUE.slate);
    m.big.patch((u, v) => line(1 - u * 2, -0.34, -v * o.deep), n, 2, (u, v) => [u * o.half * 2, v * o.deep], rafters, HUE.deep);
    m.big.patch((u, v) => line(u * 2 - 1, -0.34 + v * 0.34, 0.02), n, 1, (u, v) => [u, v], timber, HUE.cap);
    m.big.patch((u, v) => line(u * 2 - 1, -0.56 + v * 0.26, 0.08), n, 1, (u, v) => [u, v], gold, HUE.gold);
    m.big.patch((u, v) => { const t = (u * 2 - 1) * 0.86; return [t * o.half, -0.25 + (f(t) + 0.1) * v, -0.5]; }, n, 1, (u, v) => [u * o.half * 2, v * o.rise], timber, HUE.deep);
    m.big.box(0, 0.02, -0.42, o.half * 1.9, 0.5, 0.34, timber, HUE.red, 2);
    m.big.at(0, o.rise * 0.42, -0.36, 0, () => m.big.lathe(0, 0, [[0, -0.62], [0.5, -0.36], [0.82, 0.05], [0.5, 0.45], [0, 0.6]], 8, gold, HUE.gold), 1.5, 1, 0.2);
    m.big.box(0, o.rise + 0.2, -o.deep / 2, 0.5, 0.56, o.deep + 0.2, timber, HUE.ridge, 3);
    m.big.box(0, o.rise + 0.32, 0.16, 0.9, 0.95, 0.18, gold, HUE.gold);
  });
}

/** Railing between two points on a level. */
export function railing(m: Model, a: V, b: V, h: number, gap: number, hex: string = HUE.red, caps = true): void {
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const n = Math.max(1, Math.round(len / gap));
  const P = (t: number, y: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + y, a[2] + (b[2] - a[2]) * t];
  m.big.beam(P(0, h), P(1, h), 0.16, 0.13, timber, hex);
  m.big.beam(P(0, h * 0.62), P(1, h * 0.62), 0.09, 0.09, timber, hex);
  m.fine.beam(P(0, h * 0.25), P(1, h * 0.25), 0.09, 0.09, timber, hex);
  for (let i = 0; i <= n; i++) {
    const p = P(i / n, 0);
    m.fine.box(p[0], p[1] + h * 0.53, p[2], 0.14, h * 1.06, 0.14, timber, hex);
    if (caps) m.fine.box(p[0], p[1] + h * 1.1, p[2], 0.19, 0.12, 0.19, gold, HUE.gold);
  }
}

/** Lit window with a timber lattice, on a wall facing +z. */
export function windowPane(m: Model, x: number, y: number, z: number, w: number, h: number, frame: string = HUE.deep): void {
  m.big.quad([x - w / 2, y - h / 2, z + 0.05], [x + w / 2, y - h / 2, z + 0.05], [x + w / 2, y + h / 2, z + 0.05], [x - w / 2, y + h / 2, z + 0.05], lattice, HUE.paper, Infinity, x, y);
  for (const s of [-1, 1]) {
    m.fine.box(x + (s * w) / 2, y, z + 0.08, 0.14, h + 0.14, 0.16, timber, frame);
    m.fine.box(x, y + (s * h) / 2, z + 0.08, w + 0.3, 0.14, 0.2, timber, frame, Infinity, '');
  }
}

/** One storey of white plaster between dark beams. `panes` is the window count on front and sides. */
export function storey(m: Model, o: { hw: number; hd: number; y: number; h: number; panes: [number, number]; pw?: number; ph?: number; studs?: string }): void {
  const { hw, hd, y, h } = o;
  m.big.box(0, y + h / 2, 0, hw * 2, h, hd * 2, plaster, HUE.plaster, 1.7, 'tb');
  const stud = o.studs ?? HUE.dark;
  for (let side = 0; side < 4; side++) {
    const [a, out] = side % 2 ? [hd, hw] : [hw, hd];
    const n = o.panes[side % 2]!;
    m.at(0, 0, 0, (side * Math.PI) / 2, () => {
      m.big.box(0, y + 0.28, out + 0.06, a * 2 + 0.3, 0.56, 0.2, timber, stud, 3);
      m.big.box(0, y + h - 0.2, out + 0.06, a * 2 + 0.3, 0.4, 0.24, timber, stud, 3, '');
      m.fine.box(0, y + h * 0.78, out + 0.04, a * 2, 0.14, 0.12, timber, stud, 3);
      for (let i = 0; i <= n; i++) m.big.box((i / n - 0.5) * 2 * (a - 0.1), y + h / 2, out + 0.05, 0.26, h, 0.2, timber, stud, 2);
      for (let i = 0; i < n; i++) {
        const w = Math.min(o.pw ?? 1.5, (a * 2) / n - 0.6);
        windowPane(m, ((i + 0.5) / n - 0.5) * 2 * (a - 0.1), y + h * 0.5, out, w, o.ph ?? h * 0.38);
      }
      // Bracket blocks carry the eaves.
      const k = Math.max(3, Math.round(a / 0.9));
      for (let i = 0; i <= k; i++) m.fine.box((i / k - 0.5) * 2 * a, y + h - 0.02, out + 0.42, 0.24, 0.3, 0.75, timber, HUE.deep);
    });
  }
}

/** Flared dry-stone castle base: half sizes at the foot, pulled in by `batter`. */
export function stoneBase(m: Model, hw: number, hd: number, y0: number, y1: number, batter: number, hex: string = HUE.stone): void {
  for (let side = 0; side < 4; side++) {
    const [a, out] = side % 2 ? [hd, hw] : [hw, hd];
    m.at(0, 0, 0, (side * Math.PI) / 2, () => {
      const inn = (v: number): number => batter * (1 - (1 - v) ** 1.9);
      m.big.patch((u, v) => [(u * 2 - 1) * (a - inn(v)), y0 + (y1 - y0) * v, out - inn(v)], Math.round(a / 1.2), 5, (u, v) => [u * a * 2 + side * 31, (y1 - y0) * v], ashlar, hex);
    });
  }
  m.big.box(0, y1 + 0.1, 0, (hw - batter) * 2 + 0.3, 0.3, (hd - batter) * 2 + 0.3, carved, HUE.pale, 4);
}

/** Open timber hall: red columns, lit lattice walls set back from them. */
export function timberHall(m: Model, o: { hw: number; hd: number; y: number; h: number; bays: [number, number]; walls?: number; open?: string; posts?: number }): void {
  const { hw, hd, y, h } = o;
  const set = o.walls ?? 0;
  for (let side = 0; side < 4; side++) {
    const [a, out] = side % 2 ? [hd, hw] : [hw, hd];
    const n = o.bays[side % 2]!;
    m.at(0, 0, 0, (side * Math.PI) / 2, () => {
      for (let i = 0; i < n; i++) {
        const x = (i / n - 0.5) * 2 * a;
        post(m.big, x, y, out, h, o.posts ?? 0.2);
        m.fine.box(x, y + 0.14, out, 0.62, 0.28, 0.62, carved, HUE.pale);
        m.fine.box(x, y + h - 0.95, out, 0.56, 0.16, 0.56, gold, HUE.gold, Infinity, '');
        for (const s of [-1, 1]) m.fine.beam([x + s * 0.15, y + h - 0.85, out], [x + s * 0.85, y + h - 0.3, out], 0.18, 0.22, timber, HUE.deep);
      }
      m.big.box(0, y + h - 0.2, out, a * 2 + 0.7, 0.42, 0.34, timber, HUE.red, 2.4, '');
      m.big.box(0, y + h - 0.72, out, a * 2 + 0.5, 0.2, 0.2, timber, HUE.deep, 2.4, '');
      if (o.open?.includes('fkrl'[[0, 2, 1, 3].indexOf(side)]!) || (o.walls === undefined)) return;
      const wa = a - set;
      const wo = out - set;
      for (let i = 0; i < n; i++) {
        const w = (wa * 2) / n;
        const x = (i + 0.5) * w - wa;
        m.big.box(x, y + 0.45, wo, w, 0.9, 0.12, timber, HUE.deep, 2);
        windowPane(m, x, y + 0.9 + (h - 1.9) / 2, wo, w - 0.3, h - 1.95, HUE.red);
        m.big.box(x - w / 2, y + h / 2, wo, 0.26, h, 0.26, timber, HUE.red, 2);
      }
      m.big.box(wa, y + h / 2, wo, 0.26, h, 0.26, timber, HUE.red, 2);
      m.big.box(0, y + h - 0.5, wo, wa * 2, 1, 0.14, plaster, HUE.plaster, 2);
    });
  }
}

/** Steps climbing from (z0, y0) to (z1, y1) towards -z, with stone cheeks. */
export function flight(m: Model, x: number, hw: number, z0: number, y0: number, z1: number, y1: number): void {
  const n = Math.round((y1 - y0) / (coarse.by > 1 ? 0.7 : 0.27));
  const rng = createRng(9);
  for (let i = 0; i < n; i++) {
    const a = z0 + ((z1 - z0) * i) / n;
    const b = z0 + ((z1 - z0) * (i + 1)) / n;
    const lo = y0 + ((y1 - y0) * i) / n;
    const hi = y0 + ((y1 - y0) * (i + 1)) / n;
    const u = rng() * 9;
    m.big.quad([x - hw, lo, a], [x + hw, lo, a], [x + hw, hi, a], [x - hw, hi, a], carved, HUE.stone, 4, u, lo);
    m.big.quad([x - hw, hi, a], [x + hw, hi, a], [x + hw, hi, b], [x - hw, hi, b], carved, HUE.pale, 4, u, a);
  }
  for (const s of [-1, 1]) {
    const cx = x + s * (hw + 0.45);
    const P = (dx: number, y: number, z: number): V => [cx + dx, y, z];
    const o = 0.45;
    const [t0, t1] = [y0 + 0.85, y1 + 0.85];
    m.big.quad(P(-o, t0, z0), P(o, t0, z0), P(o, t1, z1), P(-o, t1, z1), carved, HUE.pale, 2.5);
    m.big.quad(P(o, y0 - 1, z0), P(o, y0 - 1, z1), P(o, t1, z1), P(o, t0, z0), ashlar, HUE.stone, 2.5);
    m.big.quad(P(-o, y0 - 1, z1), P(-o, y0 - 1, z0), P(-o, t0, z0), P(-o, t1, z1), ashlar, HUE.stone, 2.5);
    m.big.quad(P(-o, y0 - 1, z0), P(o, y0 - 1, z0), P(o, t0, z0), P(-o, t0, z0), ashlar, HUE.stone);
    m.big.box(cx, y0 + 0.55, z0 + 0.1, 1.25, 1.9, 1.25, carved, HUE.pale);
    m.big.lathe(cx, z0 + 0.1, [[0.3, y0 + 1.5], [0.46, y0 + 1.75], [0.4, y0 + 2], [0, y0 + 2.35]], 8, gold, HUE.gold);
  }
}

export { plaster, tile, timber, ashlar, gold, lattice, flagstone, carved, rafters };
