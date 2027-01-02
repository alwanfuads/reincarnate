import { CHUNK, WORLD_SEED, inWorld } from './constants';
import { gorgeLine, lavaAt, riftAt, shoreAt, streamAt, wilds } from './lands';
import { createRng, lerp } from './math';
import { hash2, noise } from './noise';
import { builtUp } from './realms';
import { valleyWeight } from './river-valley';
import { SAKURA, sakuraWeight } from './sanctuary';
import { shardSolid, type Solid } from './solids';
import { biomeAt, heightAt, newBiome, pathDistance } from './terrain';

/** What the dead ages left behind: bones of beasts in the ash and in the ice, and mines for black glass. */
export type Vec = readonly [x: number, y: number, z: number];
/** Puts a solid together; every part has one colour. For bones red is how bright it is; for mines see `mineSolid`. */
export class Maker {
  readonly pos: number[] = [];
  readonly idx: number[] = [];
  readonly col: number[] = [];
  point(p: Vec, c: Vec): number {
    this.pos.push(...p);
    this.col.push(...c);
    return this.pos.length / 3 - 1;
  }
  /** A bent rod through these points, closed at both ends. */
  rod(way: readonly Vec[], thick: (t: number) => number, sides: number, c: Vec): void {
    let last = -1;
    way.forEach((p, i) => {
      const [a, b] = [way[Math.max(0, i - 1)]!, way[Math.min(way.length - 1, i + 1)]!];
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
      const l = Math.hypot(...d) || 1;
      const t = [d[0] / l, d[1] / l, d[2] / l] as const;
      // Any direction across the rod will do, as long as it does not jump from ring to ring.
      const up: Vec = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      let u = [up[1] * t[2] - up[2] * t[1], up[2] * t[0] - up[0] * t[2], up[0] * t[1] - up[1] * t[0]] as [number, number, number];
      const m = Math.hypot(...u);
      u = [u[0] / m, u[1] / m, u[2] / m];
      const v = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]] as const;
      const r = thick(i / (way.length - 1));
      const ring = this.pos.length / 3;
      for (let k = 0; k < sides; k++) {
        const [s, q] = [Math.sin((k / sides) * Math.PI * 2) * r, Math.cos((k / sides) * Math.PI * 2) * r];
        this.point([p[0] + u[0] * q + v[0] * s, p[1] + u[1] * q + v[1] * s, p[2] + u[2] * q + v[2] * s], c);
      }
      if (last >= 0) for (let k = 0; k < sides; k++) {
        const n = (k + 1) % sides;
        this.idx.push(last + k, last + n, ring + k, ring + k, last + n, ring + n);
      }
      last = ring;
      for (const [end, way_] of [[0, 1], [way.length - 1, -1]] as const) if (i === end) for (let k = 1; k < sides - 1; k++) this.idx.push(ring, ...(way_ > 0 ? [ring + k + 1, ring + k] : [ring + k, ring + k + 1]));
    });
  }
  box([x, y, z]: Vec, [hx, hy, hz]: Vec, c: Vec): void {
    for (const [ax, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]] as const) {
      const at = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
        const q = [0, 0, 0];
        q[ax] = s;
        q[(ax + 1) % 3] = a! * s;
        q[(ax + 2) % 3] = b!;
        return this.point([x + q[0]! * hx, y + q[1]! * hy, z + q[2]! * hz], c);
      });
      this.idx.push(at[0]!, at[1]!, at[2]!, at[0]!, at[2]!, at[3]!);
    }
  }
  /** A body through rings along x: [x, height of its middle, half its width, half its height]. */
  hull(rings: readonly (readonly [number, number, number, number])[], sides: number, look: (ring: number, angle: number) => [pull: number, shade: number]): void {
    const first = this.pos.length / 3;
    rings.forEach(([x, y, w, h], i) => {
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const [pull, shade] = look(i, a);
        this.point([x, y + Math.sin(a) * h * (pull * 0.4 + 0.6), Math.cos(a) * w * pull], [shade, 0, 0]);
      }
      if (i) for (let k = 0; k < sides; k++) {
        const [a, b, c, d] = [first + (i - 1) * sides + k, first + (i - 1) * sides + ((k + 1) % sides), first + i * sides + k, first + i * sides + ((k + 1) % sides)];
        this.idx.push(a, b, c, c, b, d);
      }
    });
    const end = first + (rings.length - 1) * sides;
    for (let k = 1; k < sides - 1; k++) this.idx.push(first, first + k + 1, first + k, end, end + k, end + k + 1);
  }
  get solid(): Solid { return { positions: new Float32Array(this.pos), indices: new Uint32Array(this.idx), colors: new Float32Array(this.col) }; }
}

const BONE: Vec = [1, 0, 0];
const WORN: Vec = [0.72, 0, 0];

/** The skull of a dragon that reaches from x -1 to 1 and lies on its jaw; `at` places a smaller one. */
function dragonSkull(m: Maker, [ox, oy, oz]: Vec = [0, 0, 0], s = 1): void {
  const p = (x: number, y: number, z: number): Vec => [ox + x * s, oy + y * s, oz + z * s];
  const rings = ([[-0.78, 0.6, 0.16, 0.18], [-0.62, 0.64, 0.4, 0.3], [-0.38, 0.66, 0.5, 0.37], [-0.16, 0.63, 0.46, 0.35], [0, 0.58, 0.4, 0.31], [0.14, 0.53, 0.35, 0.26], [0.34, 0.46, 0.26, 0.19], [0.62, 0.4, 0.2, 0.14], [0.86, 0.37, 0.18, 0.13], [0.99, 0.34, 0.14, 0.09], [1.05, 0.32, 0.05, 0.04]] as const)
    .map(([x, y, w, h]) => [ox + x * s, oy + y * s, w * s, h * s] as const);
  const before = m.pos.length;
  m.hull(rings, 14, (i, a) => {
    const side = Math.abs(Math.cos(a));
    const eye = (i === 3 || i === 4) && side > 0.75 && Math.sin(a) > -0.1 && Math.sin(a) < 0.7;
    const nose = i === 8 && Math.sin(a) > 0.4 && side > 0.3;
    // A brow above the eyes, and a crest along the middle.
    const brow = (i === 3 || i === 4) && Math.sin(a) > 0.7 && side > 0.3 ? 1.12 : 1;
    return eye ? [0.5, 0.1] : nose ? [0.72, 0.16] : [brow * (0.97 + hash2(i, Math.round(a * 9), 4) * 0.06), 1];
  });
  for (let i = before + 2; i < m.pos.length; i += 3) m.pos[i]! += oz;
  for (const q of [-1, 1]) {
    m.rod([p(-0.5, 0.86, q * 0.26), p(-0.78, 1.06, q * 0.4), p(-1.1, 1.16, q * 0.54), p(-1.42, 1.4, q * 0.58), p(-1.56, 1.72, q * 0.5)], (t) => s * (0.11 * (1 - t) + 0.006), 7, WORN);
    m.rod([p(-0.36, 0.62, q * 0.46), p(-0.55, 0.6, q * 0.68), p(-0.8, 0.68, q * 0.8)], (t) => s * (0.065 * (1 - t) + 0.005), 5, WORN);
    m.rod([p(-0.52, 0.34, q * 0.4), p(-0.2, 0.1, q * 0.38), p(0.3, 0.07, q * 0.24), p(0.94, 0.1, q * 0.07)], (t) => s * (0.085 - t * 0.03), 6, BONE);
    for (let i = 0; i < 12; i++) {
      const x = 0.28 + i * 0.125;
      const z = q * lerp(0.235, 0.11, i / 5);
      const long = i === 4 ? 0.24 : 0.15 - (i % 2) * 0.05;
      m.rod([p(x, 0.34 - i * 0.008, z), p(x + 0.015, 0.34 - long, z * 0.94)], (t) => s * (0.034 * (1 - t) + 0.002), 4, BONE);
    }
  }
}

/** A whole beast of x -1 to 1, half sunk: tail, arched back with its spines, ribs, and the skull before it. */
export function beastSolid(): Solid {
  const m = new Maker();
  const spine = (t: number): Vec => [-1 + t * 1.62, t < 0.2 ? 0.015 + t * 0.35 : 0.085 + Math.sin(Math.min(1, (t - 0.2) / 0.55) * 1.57) * 0.37 - Math.max(0, t - 0.75) * 0.9, Math.sin(t * 5.2) * 0.07];
  m.rod(Array.from({ length: 25 }, (_, i) => spine(i / 24)), (t) => 0.008 + 0.033 * Math.sin(Math.min(1, t * 1.5) * 1.57), 6, WORN);
  for (let i = 3; i < 24; i++) {
    const [x, y, z] = spine(i / 24);
    const up = 0.035 + 0.1 * Math.sin((i / 24) * Math.PI) ** 2;
    m.rod([[x, y, z], [x - 0.03, y + up, z]], (t) => 0.02 * (1 - t * 0.8), 4, BONE);
  }
  for (let i = 0; i < 10; i++) {
    const t = 0.44 + i * 0.043;
    const [x, y, z] = spine(t);
    const w = 0.3 * Math.sin(0.55 + i * 0.21);
    for (const q of [-1, 1]) {
      // Time broke some of them.
      const whole = hash2(i, q, 21) < 0.24 ? 0.5 + hash2(i, q, 22) * 0.25 : 1;
      const way: Vec[] = [];
      for (let k = 0; k <= 6; k++) {
        const a = (k / 6) * whole;
        way.push([x + a * 0.05 - Math.sin(a * 3) * 0.03, y * (1 - a ** 1.7) + 0.03 - a * 0.07, z + q * w * Math.sin(Math.min(1, a * 1.25) * 1.57) * (1 - Math.max(0, a - 0.72) * 1.1)]);
      }
      m.rod(way, (k) => 0.017 * (1 - k * 0.45), 5, BONE);
    }
  }
  for (const q of [-1, 1]) {
    // Hip, thigh and shin; shoulder and fore leg.
    m.rod([[-0.34, 0.38, 0], [-0.38, 0.3, q * 0.14], [-0.44, 0.2, q * 0.19]], () => 0.035, 5, WORN);
    m.rod([[-0.42, 0.22, q * 0.2], [-0.3, 0.13, q * 0.3], [-0.2, 0.04, q * 0.35]], (t) => 0.026 + 0.02 * Math.abs(t - 0.5), 5, BONE);
    m.rod([[-0.2, 0.05, q * 0.36], [-0.36, 0.01, q * 0.44]], (t) => 0.02 + 0.014 * Math.abs(t - 0.5), 5, BONE);
    m.rod([[0.38, 0.34, q * 0.16], [0.42, 0.15, q * 0.3], [0.4, 0.0, q * 0.33]], (t) => 0.024 + 0.02 * Math.abs(t - 0.5), 5, BONE);
  }
  dragonSkull(m, [0.86, -0.02, 0.03], 0.24);
  return m.solid;
}

export function skullSolid(): Solid {
  const m = new Maker();
  dragonSkull(m);
  return m.solid;
}

/** An ancient elephant that the ice gave back: domed skull, long tusks, and the first ribs behind it. */
export function mammothSolid(): Solid {
  const m = new Maker();
  m.hull([[-0.3, 0.5, 0.12, 0.16], [-0.22, 0.56, 0.3, 0.34], [-0.06, 0.62, 0.36, 0.42], [0.08, 0.6, 0.33, 0.4], [0.18, 0.5, 0.28, 0.3], [0.27, 0.36, 0.22, 0.22], [0.36, 0.24, 0.17, 0.14], [0.42, 0.18, 0.1, 0.07]], 14, (i, a) => {
    const side = Math.abs(Math.cos(a));
    const eye = (i === 3 || i === 4) && side > 0.72 && Math.abs(Math.sin(a) + 0.12) < 0.45;
    const trunk = (i === 4 || i === 5) && Math.sin(a) > 0.85;
    return eye ? [0.62, 0.12] : trunk ? [0.6, 0.18] : [1, 1];
  });
  for (const q of [-1, 1]) {
    m.rod([[0.3, 0.22, q * 0.15], [0.5, 0.1, q * 0.28], [0.78, 0.1, q * 0.42], [1.05, 0.26, q * 0.46], [1.22, 0.54, q * 0.38], [1.24, 0.82, q * 0.22], [1.14, 1.0, q * 0.08]], (t) => 0.072 * (1 - t ** 2.2 * 0.88), 8, BONE);
    m.rod([[-0.1, 0.2, q * 0.26], [0.12, 0.05, q * 0.2], [0.34, 0.03, q * 0.06]], () => 0.06, 6, WORN);
    for (let i = 0; i < 5; i++) {
      const x = -0.52 - i * 0.15;
      const w = 0.42 * (1 - i * 0.07);
      const tall = 0.62 - i * 0.06;
      const whole = hash2(i, q, 23) < 0.3 ? 0.62 : 1;
      m.rod(Array.from({ length: 7 }, (_, k): Vec => {
        const a = (k / 6) * whole * 1.9;
        return [x - a * 0.04, Math.cos(a) * tall * (a > 1.57 ? 0.4 : 1) + 0.02, q * Math.sin(a) * w];
      }), (t) => 0.034 * (1 - t * 0.4), 5, BONE);
    }
  }
  m.rod([[-0.3, 0.6, 0], [-0.55, 0.66, 0], [-0.85, 0.58, 0], [-1.18, 0.4, 0], [-1.36, 0.16, 0]], (t) => 0.06 * (1 - t * 0.5), 6, WORN);
  return m.solid;
}

/** A hill with a timbered way into it, rails and a cart, looking towards +x. Green marks timber, blue the dark inside, a low red black glass. */
export function mineSolid(): Solid {
  const m = new Maker();
  const [ROCK, WOOD, DARK, GLASS] = [[1, 0, 0], [1, 1, 0], [0, 0, 1], [0.1, 0, 0]] as const satisfies readonly Vec[];
  const [sides, rows] = [20, 7];
  const door = (x: number, y: number, z: number): Vec => (x > 0.3 && Math.abs(z) < 0.33 && y < 0.64 ? [Math.min(x, 0.68), y, z] : [x, y, z]);
  for (let j = 0; j < rows; j++) for (let k = 0; k < sides; k++) {
    const [a, e] = [(k / sides) * Math.PI * 2, (j / rows) * 1.5];
    const r = 1 + (hash2(k, j, 31) - 0.5) * 0.26 + noise(k * 0.8, j * 0.9, 32) * 0.16;
    m.point(door(Math.cos(a) * Math.cos(e) * r, j ? Math.sin(e) * r * (0.95 + Math.cos(a * 2 + 1) * 0.12) : -0.25, Math.sin(a) * Math.cos(e) * r), ROCK);
  }
  const top = m.point([0.02, 1.08, 0.05], ROCK);
  for (let j = 0; j < rows; j++) for (let k = 0; k < sides; k++) {
    const [a, b] = [j * sides + k, j * sides + ((k + 1) % sides)];
    if (j === rows - 1) m.idx.push(a, top, b);
    else m.idx.push(a, a + sides, b, b, a + sides, b + sides);
  }
  m.box([0.75, 0.2, 0], [0.03, 0.27, 0.21], DARK);
  for (const x of [0.82, 1.06]) {
    for (const q of [-1, 1]) m.box([x, 0.2, q * 0.225], [0.03, 0.3, 0.032], WOOD);
    m.box([x, 0.5, 0], [0.036, 0.034, 0.32], WOOD);
  }
  for (let i = -2; i <= 2; i++) m.box([0.93, 0.545, i * 0.125], [0.19, 0.012, 0.055], WOOD);
  for (const q of [-1, 1]) m.box([1.32, 0.005, q * 0.09], [0.55, 0.012, 0.011], DARK);
  for (let i = 0; i < 7; i++) m.box([0.9 + i * 0.155, -0.006, 0], [0.022, 0.012, 0.15], WOOD);
  m.box([1.5, 0.13, 0], [0.15, 0.075, 0.1], WOOD);
  for (const [dx, q] of [[-0.09, -1], [0.09, -1], [-0.09, 1], [0.09, 1]] as const) m.box([1.5 + dx, 0.04, q * 0.09], [0.034, 0.034, 0.014], DARK);
  const glass = shardSolid();
  for (const [x, y, z, s, h] of [[1.5, 0.16, 0, 0.1, 0.14], [0.55, 0.4, 0.62, 0.2, 0.42], [0.35, 0.55, -0.66, 0.17, 0.4], [1.02, -0.05, 0.56, 0.13, 0.24]] as const) {
    const first = m.pos.length / 3;
    for (let i = 0; i < glass.positions.length; i += 3) m.point([x + glass.positions[i]! * s, y + glass.positions[i + 1]! * h, z + glass.positions[i + 2]! * s], GLASS);
    for (const i of glass.indices) m.idx.push(first + i);
  }
  return m.solid;
}

/** A slab with columns of writing on both faces, under a carved head, on a worn base. 1 high. Red is the brightness; green marks the grooves. */
export function steleSolid(): Solid {
  const m = new Maker();
  const [STONE, CUT]: [Vec, Vec] = [[1, 0, 0], [0.5, 1, 0]];
  m.box([0, 0.02, 0], [0.36, 0.09, 0.22], [0.85, 0, 0]);
  m.box([0, 0.13, 0], [0.3, 0.03, 0.16], [0.95, 0, 0]);
  const first = m.pos.length / 3;
  // The slab: narrower towards the top, one corner broken off long ago.
  const edge = [[-0.235, 0.15], [0.24, 0.15], [0.225, 0.52], [0.21, 0.79], [0.13, 0.86], [0.04, 0.95], [-0.1, 0.96], [-0.19, 0.9], [-0.215, 0.79], [-0.225, 0.5]] as const;
  for (const z of [0.07, -0.07]) for (const [x, y] of edge) m.point([x, y, z * (1.1 - y * 0.25)], STONE);
  const n = edge.length;
  for (let k = 1; k < n - 1; k++) m.idx.push(first, first + k, first + k + 1, first + n, first + n + k + 1, first + n + k);
  for (let k = 0; k < n; k++) {
    const q = (k + 1) % n;
    m.idx.push(first + k, first + n + k, first + q, first + q, first + n + k, first + n + q);
  }
  for (const face of [1, -1]) {
    m.box([-0.02, 0.855, face * 0.064], [0.1, 0.014, 0.008], CUT);
    for (let c = 0; c < 5; c++) for (let r = 0; r < 9; r++) {
      // Rain has eaten some of the signs.
      if (hash2(c + face * 9, r, 51) < 0.16) continue;
      const [x, y] = [-0.15 + c * 0.075, 0.25 + r * 0.061];
      const z = face * 0.07 * (1.1 - y * 0.25);
      const w = 0.014 + hash2(c, r, 52) * 0.01;
      m.box([x, y + 0.011, z], [w, 0.0035, 0.003], CUT);
      m.box([x + (hash2(c, r, 53) - 0.5) * 0.014, y, z], [0.0035, 0.018, 0.003], CUT);
      if (hash2(r, c, 54) > 0.4) m.box([x, y - 0.011, z], [w * 0.8, 0.0035, 0.003], CUT);
    }
  }
  return m.solid;
}

/** Eternal Ice: a long block with worn edges that drove itself into the ground aslant, and chips around its foot. */
export function blockSolid(): Solid {
  const m = new Maker();
  const ring = (y: number, k: number, bend: number): Vec[] => Array.from({ length: 8 }, (_, i): Vec => {
    // A rectangle whose corners are ground off.
    const [cx, cz] = ([[1, 0.55], [0.6, 1], [-0.6, 1], [-1, 0.55], [-1, -0.55], [-0.6, -1], [0.6, -1], [1, -0.55]] as const)[i]!;
    const w = k * (0.95 + hash2(i, Math.round(y * 20), 41) * 0.1);
    return [cx * 0.5 * w + y * 0.34 + bend, y, cz * 0.36 * w + y * 0.1];
  });
  const block = (at: Vec, s: number, h: number, lean: number): void => {
    const first = m.pos.length / 3;
    const rows = [[0, 0.8], [0.18, 1], [0.55, 1.04], [0.86, 0.94], [0.97, 0.74], [1, 0.42]] as const;
    for (const [y, k] of rows) for (const [x, py, z] of ring(y, k, 0)) m.point([at[0] + x * s + py * lean, at[1] + py * h, at[2] + z * s], [1, 0, 0]);
    for (let j = 0; j < rows.length - 1; j++) for (let k = 0; k < 8; k++) {
      const [a, b] = [first + j * 8 + k, first + j * 8 + ((k + 1) % 8)];
      m.idx.push(a, a + 8, b, b, a + 8, b + 8);
    }
    const cap = first + (rows.length - 1) * 8;
    for (let k = 1; k < 7; k++) m.idx.push(cap, cap + k + 1, cap + k);
  };
  block([0, 0, 0], 1, 1, 0);
  block([-0.62, 0.02, 0.36], 0.42, 0.3, -0.5);
  block([0.5, 0.02, -0.56], 0.3, 0.2, 0.3);
  return m.solid;
}

export type RelicKind = 'beast' | 'skull' | 'mammoth' | 'mine' | 'stele';
/** `tone`: 4 for bones in ash, 5 for bones in ice. */
export interface Relic { kind: RelicKind; x: number; y: number; z: number; size: number; turn: number; tone: number;
  /** Which of the inscriptions a stele carries. */
  story: number }
/** Numbers of the inscriptions: in the demon land, in the ice, and everywhere else. */
export const STORIES = { demon: [0, 8], ice: [8, 6], world: [14, 10] } as const;
const biome = newBiome();

/** Near where travellers arrive something is always to be seen. */
const SIGHTS: readonly (readonly [RelicKind, number, number, number, number])[] = [['beast', -1642, -1962, 11, 2.3], ['mammoth', 1833, -2166, 5.5, 0.4]];

/** The ground a relic of this size would lie on, or null where it is uneven or taken by water, fire or a chasm. */
export function bed(x: number, z: number, r: number, rough: number): number | null {
  let [lo, hi] = [Infinity, -Infinity];
  for (let k = 0; k < 12; k++) {
    const [px, pz] = [x + Math.cos(k * 0.524) * r * (k % 2 ? 1 : 0.55), z + Math.sin(k * 0.524) * r * (k % 2 ? 1 : 0.55)];
    const h = heightAt(px, pz);
    [lo, hi] = [Math.min(lo, h), Math.max(hi, h)];
    if (hi - lo > rough || builtUp(px, pz) || lavaAt(px, pz) > 0 || riftAt(px, pz) > 0) return null;
  }
  return lo;
}

const cache = new Map<number, Relic | null>();
/** What lies in a chunk. Deterministic, like everything that stands in the world. */
export function relicIn(cx: number, cz: number): Relic | null {
  const key = cx * 65536 + cz;
  const have = cache.get(key);
  if (have !== undefined) return have;
  if (cache.size > 900) cache.clear();
  const make = (): Relic | null => {
    for (const [kind, x, z, size, turn] of SIGHTS) if (Math.floor(x / CHUNK) === cx && Math.floor(z / CHUNK) === cz) return { kind, x, z, size, turn, y: (bed(x, z, size * 0.5, 9) ?? heightAt(x, z)) - size * 0.02, tone: kind === 'beast' ? 4 : 5, story: 0 };
    const [mx, mz] = [(cx + 0.5) * CHUNK, (cz + 0.5) * CHUNK];
    const stone = hash2(cx, cz, WORLD_SEED + 641);
    const far = mz > -1250;
    // Away from the dead lands there is at most a lone stone with writing.
    if (far && stone > 0.03) return null;
    if (!inWorld(mx, mz, 60) || wilds(mx, mz) < 1 || shoreAt(mx, mz).inland < 30 || sakuraWeight(mx, mz) > 0 || valleyWeight(SAKURA.x - mx, SAKURA.z - mz) > 0) return null;
    const b = biomeAt(mx, mz, biome);
    const [hot, cold] = [b.demon > 0.72, b.ice > 0.72];
    const dead = hot || cold;
    if (!dead && stone > 0.03) return null;
    const rng = createRng(Math.floor(hash2(cx, cz, WORLD_SEED + 640) * 2 ** 32));
    const [roll, pick, grow] = [rng(), rng(), rng()];
    const written = stone < (dead ? 0.26 : 0.03);
    if (!written && roll > (hot ? 0.5 : 0.34)) return null;
    const kind: RelicKind = written ? 'stele' : hot ? (pick < 0.24 ? 'mine' : pick < 0.68 ? 'beast' : 'skull') : pick < 0.5 ? 'mammoth' : pick < 0.85 ? 'beast' : 'skull';
    const size = kind === 'stele' ? 2.1 + grow * 0.9 : kind === 'beast' ? 8 + grow * 7 : kind === 'skull' ? 2.6 + grow * 2.4 : kind === 'mammoth' ? 3.6 + grow * 2.6 : 5.2 + grow;
    const [from, many] = STORIES[hot ? 'demon' : cold ? 'ice' : 'world'];
    for (let i = 0; i < 12; i++) {
      const [x, z] = [mx + (rng() - 0.5) * 40, mz + (rng() - 0.5) * 40];
      const turn = rng() * Math.PI * 2;
      if (hot ? gorgeLine(x, z) < 0.15 : streamAt(x, z) < size + 7 || pathDistance(x, z) < 4 || shoreAt(x, z).inland < size + 12) continue;
      // A story is only told where it happened.
      const here = biomeAt(x, z, biome);
      if (hot !== here.demon > 0.5 || cold !== here.ice > 0.5) continue;
      const y = bed(x, z, size * (kind === 'mine' ? 1.3 : 0.9), size * (kind === 'beast' ? 0.14 : 0.24) + 0.5);
      if (y !== null) return { kind, x, y: y - size * (kind === 'mine' ? 0 : 0.03), z, size, turn, tone: hot ? 4 : cold ? 5 : 0, story: from + Math.floor(pick * many) };
    }
    return null;
  };
  const relic = make();
  cache.set(key, relic);
  return relic;
}
