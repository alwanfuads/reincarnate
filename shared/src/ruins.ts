import { WORLD_SEED, inWorld } from './constants';
import { cragAt, gorgeLine, lavaAt, riftAt, shoreAt, streamAt, wilds } from './lands';
import { createRng, lerp } from './math';
import { hash2 } from './noise';
import { BOREAL, INFERNO } from './realms';
import { Maker, bed, type Vec } from './relics';
import { valleyWeight } from './river-valley';
import { SAKURA, sakuraWeight } from './sanctuary';
import type { Solid } from './solids';
import { biomeAt, heightAt, newBiome, pathDistance } from './terrain';

/**
 * Places the first cultivators built and left: courts around a carved circle, shrines, moon gates, statues and stone pagodas.
 * Shapes are in metres. Red is how bright a part is, green marks inlay that once held power, blue what is dark or bark.
 */
const STONE: Vec = [1, 0, 0];
const WORN: Vec = [0.82, 0, 0];
const INLAY: Vec = [0.5, 1, 0];
const DARK: Vec = [0, 0, 1];

class Mason extends Maker {
  /** Rings around an upright axis, closed above and below: height, half width along x and z, and where its middle lies. */
  turned(rings: readonly (readonly [y: number, rx: number, rz: number, x?: number, z?: number])[], sides: number, c: Vec, pull: (ring: number, angle: number) => number = () => 1): void {
    const first = this.pos.length / 3;
    rings.forEach(([y, rx, rz, x = 0, z = 0], i) => {
      for (let k = 0; k < sides; k++) {
        const a = ((k + 0.5) / sides) * Math.PI * 2;
        const q = pull(i, a);
        this.point([x + Math.cos(a) * rx * q, y, z + Math.sin(a) * rz * q], c);
      }
      if (i) for (let k = 0; k < sides; k++) {
        const [a, b] = [first + (i - 1) * sides + k, first + (i - 1) * sides + ((k + 1) % sides)];
        this.idx.push(a, a + sides, b, b, a + sides, b + sides);
      }
    });
    const end = first + (rings.length - 1) * sides;
    for (let k = 1; k < sides - 1; k++) this.idx.push(end, end + k + 1, end + k);
  }
  /** A flat line on the ground. */
  line(x0: number, z0: number, x1: number, z1: number, y: number, w: number): void {
    const l = Math.hypot(x1 - x0, z1 - z0);
    const [nx, nz] = [(-(z1 - z0) / l) * w, ((x1 - x0) / l) * w];
    const at = [[x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz], [x0 - nx, z0 - nz]].map(([x, z]) => this.point([x!, y, z!], INLAY));
    this.idx.push(at[0]!, at[1]!, at[2]!, at[0]!, at[2]!, at[3]!);
  }
  /** A four-sided roof whose corners sweep up. */
  roof(w: number, d: number, y: number, h: number, lift: number): void {
    const first = this.pos.length / 3;
    const n = 16;
    for (const [t, drop] of [[0, 0.16], [0, 0], [0.35, 0], [0.7, 0], [1, 0]] as const) for (let k = 0; k < n; k++) {
      const s = Math.floor(k / 4);
      const e = ((k % 4) / 4) * 2 - 1;
      const [cx, cz] = ([[e, -1], [1, e], [-e, 1], [-1, -e]] as const)[s]!;
      const corner = e ** 4;
      const q = 1 - t * 0.92;
      this.point([cx * w * q * (1 + corner * 0.07 * (1 - t)), y + h * t ** 1.5 + corner * lift * (1 - t) ** 2 - drop, cz * d * q * (1 + corner * 0.07 * (1 - t))], t ? WORN : STONE);
    }
    for (let j = 0; j < 4; j++) for (let k = 0; k < n; k++) {
      const [a, b] = [first + j * n + k, first + j * n + ((k + 1) % n)];
      this.idx.push(a, a + n, b, b, a + n, b + n);
    }
    for (let k = 1; k < n - 1; k++) this.idx.push(first, first + k, first + k + 1, first + 4 * n, first + 4 * n + k + 1, first + 4 * n + k);
  }
}

/** A pillar with carved bands that snapped off, 4.6 high. */
export function columnSolid(): Solid {
  const m = new Mason();
  m.box([0, -0.45, 0], [0.62, 0.7, 0.62], WORN);
  m.turned([[0.25, 0.56, 0.56], [0.4, 0.6, 0.6], [0.55, 0.44, 0.44], [1.5, 0.4, 0.4], [1.56, 0.46, 0.46], [1.74, 0.46, 0.46], [1.8, 0.39, 0.39], [3.5, 0.37, 0.37], [4.1, 0.36, 0.36]], 10, STONE);
  // Where it broke, the edge is ragged.
  const rim = m.pos.length / 3 - 10;
  for (let k = 0; k < 10; k++) m.pos[(rim + k) * 3 + 1]! += hash2(k, 3, 61) * 0.9 - 0.25;
  for (let k = 0; k < 5; k++) {
    const a = k * 1.257;
    m.box([Math.cos(a) * 0.43, 1.65, Math.sin(a) * 0.43], [0.06, 0.05, 0.06], INLAY);
  }
  return m.solid;
}

/** Its other half: drums that rolled apart when it fell, along x. */
export function fallenSolid(): Solid {
  const m = new Mason();
  for (const [x, z, len, bend, y] of [[-1.7, 0, 1.5, 0.08, 0.3], [0.25, 0.18, 1.2, -0.16, 0.28], [1.75, -0.12, 0.9, 0.3, 0.24]] as const) {
    m.rod([[x - len / 2, y, z - bend], [x, y + 0.03, z], [x + len / 2, y, z + bend]], () => 0.38, 9, STONE);
  }
  m.box([2.9, 0.1, 0.15], [0.5, 0.24, 0.52], WORN);
  return m.solid;
}

/** What is left of a wall, 6 long: courses of stone that end in steps, and a few blocks at its foot. */
export function wallSolid(): Solid {
  const m = new Mason();
  const tops = [1, 3, 5, 6, 6, 4, 4, 2];
  tops.forEach((n, i) => {
    for (let j = -1; j < n; j++) {
      const push = (hash2(i, j, 62) - 0.5) * 0.07;
      m.box([-2.63 + i * 0.75 + (j % 2 ? 0.14 : 0), 0.22 + j * 0.45, push], [0.365 + hash2(i, j, 63) * 0.01, 0.215, 0.34], hash2(i, j, 64) < 0.4 ? WORN : STONE);
    }
  });
  m.box([0.05, 2.86, 0], [0.82, 0.07, 0.5], WORN);
  for (const [x, z, s] of [[-1.9, 0.8, 0.24], [1.3, -0.85, 0.28], [2.3, 0.75, 0.2], [0.2, 0.95, 0.16]] as const) m.box([x, s * 0.5, z], [s * 1.3, s * 0.8, s], WORN);
  return m.solid;
}

/** A lion of stone that sits on its plinth and looks along +z. */
export function guardianSolid(): Solid {
  const m = new Mason();
  m.box([0, -0.1, 0], [0.72, 0.8, 1], WORN);
  m.box([0, 0.76, 0], [0.8, 0.07, 1.08], STONE);
  // Haunches, back and chest lean up towards the head.
  m.turned([[0.8, 0.48, 0.6, 0, -0.32], [1.05, 0.56, 0.66, 0, -0.3], [1.35, 0.5, 0.56, 0, -0.16], [1.7, 0.44, 0.46, 0, 0.04], [2.05, 0.4, 0.4, 0, 0.16], [2.3, 0.3, 0.3, 0, 0.2]], 12, STONE);
  // The mane stands out in curls.
  m.turned([[1.85, 0.3, 0.3, 0, 0.16], [2.0, 0.56, 0.48, 0, 0.16], [2.3, 0.66, 0.54, 0, 0.14], [2.6, 0.58, 0.48, 0, 0.14], [2.85, 0.36, 0.32, 0, 0.14], [2.95, 0.12, 0.12, 0, 0.14]], 16, WORN, (_i, a) => 1 + 0.09 * Math.sin(a * 8));
  // Face: muzzle, jaw, brow, eyes.
  m.turned([[2.05, 0.2, 0.2, 0, 0.55], [2.12, 0.3, 0.3, 0, 0.56], [2.36, 0.36, 0.34, 0, 0.5], [2.6, 0.34, 0.28, 0, 0.44], [2.76, 0.2, 0.16, 0, 0.4]], 10, STONE);
  m.box([0, 2.3, 0.86], [0.2, 0.1, 0.1], STONE);
  m.box([0, 2.14, 0.84], [0.17, 0.035, 0.08], DARK);
  m.box([0, 2.4, 0.95], [0.08, 0.045, 0.04], WORN);
  for (const q of [-1, 1]) {
    m.box([q * 0.16, 2.5, 0.77], [0.06, 0.045, 0.04], INLAY);
    m.box([q * 0.17, 2.59, 0.77], [0.1, 0.035, 0.07], STONE);
    m.rod([[q * 0.36, 2.66, 0.2], [q * 0.46, 2.92, 0.16]], (t) => 0.12 * (1 - t * 0.7), 5, STONE);
    m.rod([[q * 0.3, 1.75, 0.3], [q * 0.33, 1.3, 0.5], [q * 0.33, 0.9, 0.56]], (t) => 0.17 - t * 0.03, 7, STONE);
    m.box([q * 0.33, 0.9, 0.68], [0.17, 0.09, 0.2], STONE);
    m.rod([[q * 0.5, 1.2, -0.3], [q * 0.58, 0.98, 0.1], [q * 0.52, 0.9, 0.3]], (t) => 0.24 - t * 0.1, 6, STONE);
  }
  m.rod([[0, 1, -0.85], [0, 1.5, -1], [0, 1.95, -0.8], [0, 2.1, -0.62]], (t) => 0.1 + Math.sin(t * 3) * 0.1, 7, WORN);
  return m.solid;
}

/** A shrine no taller than two people, open towards +z, with a bowl before it. */
export function shrineSolid(): Solid {
  const m = new Mason();
  m.box([0, -0.35, 0], [1.5, 0.6, 1.3], WORN);
  m.box([0, 0.3, 0], [1.25, 0.09, 1.05], STONE);
  m.box([0, 0.02, 1.5], [0.7, 0.14, 0.24], STONE);
  for (const x of [-1, 1]) for (const z of [-0.75, 0.75]) m.box([x, 1.25, z], [0.11, 0.9, 0.11], STONE);
  m.box([0, 1.25, -0.72], [0.95, 0.88, 0.08], WORN);
  for (const q of [-1, 1]) m.box([q * 0.98, 1.05, -0.1], [0.06, 0.68, 0.6], WORN);
  m.box([0, 1.2, -0.62], [0.72, 0.72, 0.03], DARK);
  // A tablet with a name nobody reads any more.
  m.box([0, 0.62, -0.3], [0.5, 0.24, 0.26], STONE);
  m.box([0, 1.16, -0.38], [0.2, 0.34, 0.05], STONE);
  for (let i = 0; i < 4; i++) m.box([0, 1.36 - i * 0.13, -0.325], [0.06, 0.03, 0.012], INLAY);
  m.box([0, 2.12, 0.78], [1.3, 0.09, 0.1], STONE);
  m.box([0, 2.12, -0.78], [1.3, 0.09, 0.1], STONE);
  m.roof(1.75, 1.5, 2.25, 0.95, 0.42);
  m.box([0, 3.16, 0], [0.34, 0.08, 0.12], STONE);
  m.turned([[3.2, 0.1, 0.1], [3.34, 0.17, 0.17], [3.5, 0.1, 0.1], [3.62, 0.02, 0.02]], 7, STONE);
  m.turned([[0, 0.2, 0.2, 0, 2.35], [0.35, 0.14, 0.14, 0, 2.35], [0.5, 0.36, 0.36, 0, 2.35], [0.72, 0.42, 0.42, 0, 2.35], [0.66, 0.32, 0.32, 0, 2.35]], 9, STONE);
  return m.solid;
}

/** A round terrace, 6 in radius, with a formation cut into it. */
export function daisSolid(): Solid {
  const m = new Mason();
  m.turned([[-4.5, 6.5, 6.5], [0.1, 6.35, 6.35], [0.12, 5.75, 5.75], [0.3, 5.7, 5.7]], 28, STONE, (i, a) => 1 + (hash2(i > 1 ? 1 : 0, Math.round(a * 9), 65) - 0.5) * 0.03);
  const y = 0.315;
  for (const [r, n, w] of [[5.2, 36, 0.06], [4.7, 36, 0.035], [2.5, 24, 0.05], [1, 14, 0.05]] as const) for (let k = 0; k < n; k++) {
    // Here and there the inlay was prised out.
    if (hash2(k, n, 66) < 0.13) continue;
    const [a, b] = [(k / n) * Math.PI * 2, ((k + 0.9) / n) * Math.PI * 2];
    m.line(Math.cos(a) * r, Math.sin(a) * r, Math.cos(b) * r, Math.sin(b) * r, y, w);
  }
  for (let k = 0; k < 8; k++) {
    const [a, b] = [(k / 8) * Math.PI * 2, ((k + 3) / 8) * Math.PI * 2];
    m.line(Math.cos(a) * 4.7, Math.sin(a) * 4.7, Math.cos(b) * 4.7, Math.sin(b) * 4.7, y, 0.035);
    // The eight trigrams: whole and broken bars.
    for (let i = 0; i < 3; i++) {
      const [r, c, s] = [3.0 + i * 0.27, Math.cos(a + 0.39), Math.sin(a + 0.39)];
      const bar = (from: number, to: number) => m.line(c * r - s * from, s * r + c * from, c * r - s * to, s * r + c * to, y, 0.07);
      if ((k >> i) & 1) bar(-0.42, 0.42);
      else {
        bar(-0.42, -0.08);
        bar(0.08, 0.42);
      }
    }
  }
  return m.solid;
}

/** A tree the storm brought down, roots and all, 8 long. */
export function logSolid(): Solid {
  const m = new Mason();
  const bark: Vec = [0.8, 0, 1];
  m.rod([[-3.1, 0.62, 0], [-2.2, 0.42, 0.06], [-0.4, 0.32, -0.08], [1.7, 0.26, 0.1], [3.6, 0.2, -0.05], [4.7, 0.16, 0.12]], (t) => 0.46 * (1 - t) ** 0.6 + 0.07, 9, bark);
  for (let k = 0; k < 9; k++) {
    const a = k * 0.7 + 0.2;
    const r = 0.9 + hash2(k, 1, 67) * 0.7;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    m.rod([[-2.95, 0.6, 0], [-3.3, 0.6 + s * r * 0.5, c * r * 0.5], [-3.35 - hash2(k, 2, 67) * 0.4, 0.55 + s * r, c * r], [-3.1 - hash2(k, 3, 67) * 0.7, 0.45 + s * r * 1.35, c * r * 1.35]], (t) => 0.2 * (1 - t) + 0.02, 5, bark);
  }
  for (const [x, y, z, len] of [[0.6, 0.75, 0.55, 0.7], [1.9, 0.9, -0.35, 1], [2.8, 0.35, 0.8, 0.9], [3.6, 0.8, -0.3, 0.8]] as const) m.rod([[x, 0.28, 0], [x + 0.25, 0.28 + y * 0.5, z * 0.6], [x + 0.35 + len * 0.5, 0.25 + y * len, z * len * 1.3]], (t) => 0.1 * (1 - t) + 0.015, 5, bark);
  return m.solid;
}

/** A moon gate: a round opening in a wall that has otherwise come down. It looks along z. */
export function ringSolid(): Solid {
  const m = new Mason();
  const r = 2.75;
  m.box([0, -0.4, 0], [3.9, 0.55, 0.95], WORN);
  m.box([0, 0.2, 0], [1.5, 0.05, 0.8], STONE);
  const way = (a0: number, a1: number, n: number): Vec[] => Array.from({ length: n + 1 }, (_, i): Vec => {
    const a = lerp(a0, a1, i / n);
    return [Math.sin(a) * r, 2.75 - Math.cos(a) * r, 0];
  });
  // One stretch of the arch is missing, a little right of the top.
  m.rod(way(0.35, 2.75, 14), () => 0.36, 6, STONE);
  m.rod(way(3.45, 5.93, 14), () => 0.36, 6, STONE);
  for (let k = 0; k < 22; k++) {
    const a = 0.5 + k * 0.24;
    if (a > 2.7 && a < 3.5) continue;
    for (const q of [-1, 1]) m.box([Math.sin(a) * r, 2.75 - Math.cos(a) * r, q * 0.34], [0.09, 0.09, 0.03], INLAY);
  }
  for (const q of [-1, 1]) for (let j = 0; j < (q > 0 ? 7 : 5); j++) {
    const y = 0.4 + j * 0.45;
    const inner = Math.sqrt(Math.max(0, r * r - (y - 2.75) ** 2)) + 0.2;
    const outer = 3.9 - Math.max(0, j - 2) * 0.16 - hash2(j, q, 68) * 0.3;
    if (outer > inner + 0.2) m.box([q * (inner + outer) / 2, y, 0], [(outer - inner) / 2, 0.215, 0.33 + hash2(j, q, 69) * 0.05], j % 2 ? WORN : STONE);
  }
  m.box([1.1, 0.25, 1.2], [0.4, 0.3, 0.3], WORN);
  m.box([0.2, 0.15, -1.3], [0.3, 0.2, 0.36], WORN);
  return m.solid;
}

/** A master of old, 11 high with the plinth, both hands on the hilt of a sword, looking along +z. `horned` is what the demons carved. */
export function sageSolid(horned: boolean): Solid {
  const m = new Mason();
  m.box([0, -0.6, 0], [2.7, 1.2, 2.5], WORN);
  m.turned([[0.5, 2.3, 2.1], [0.75, 2.5, 2.3], [1.15, 2.05, 1.85], [1.3, 1.9, 1.7]], 20, STONE, (i, a) => 1 + (i === 1 ? 0.07 * Math.abs(Math.sin(a * 5)) : 0));
  const big = horned ? 1.14 : 1;
  // The robe falls in folds that lose themselves towards the belt.
  m.turned([[1.3, 1.62, 1.4], [1.9, 1.5, 1.25], [3.2, 1.24, 1], [4.6, 1.02, 0.8], [5.3, 0.94, 0.72], [5.5, 1.02, 0.8], [5.75, 1.02, 0.8], [5.9, 0.98, 0.74], [6.9, 1.2 * big, 0.82], [7.6, 1.34 * big, 0.78], [8, 1.05 * big, 0.62], [8.25, 0.42, 0.4], [8.45, 0.34, 0.34]], 20, STONE, (i, a) => 1 + Math.max(0, 1 - i / 5) * 0.085 * Math.sin(a * 9 + i * 0.25));
  m.box([0, 5.62, 0.8], [0.24, 0.2, 0.06], INLAY);
  m.box([0, 3.7, 0.98], [0.28, 1.7, 0.05], WORN);
  // Head: jaw, cheeks, brow, and the hair bound up.
  m.turned([[8.3, 0.3, 0.3, 0, 0.08], [8.5, 0.44, 0.46, 0, 0.1], [8.85, 0.52, 0.54, 0, 0.06], [9.2, 0.53, 0.55, 0, 0], [9.5, 0.44, 0.46, 0, -0.03], [9.7, 0.22, 0.24, 0, -0.03]], 14, STONE);
  m.box([0, 8.9, 0.62], [0.06, 0.15, 0.08], STONE);
  for (const q of [-1, 1]) {
    m.box([q * 0.2, 9.1, 0.53], [0.15, 0.035, 0.06], STONE);
    m.box([q * 0.2, 9, 0.545], [0.1, 0.035, 0.03], horned ? INLAY : DARK);
  }
  m.box([0, 8.62, 0.56], [0.14, 0.025, 0.03], DARK);
  m.turned([[8.5, 0.5, 0.3, 0, -0.34], [9, 0.62, 0.36, 0, -0.3], [9.5, 0.52, 0.42, 0, -0.16], [9.72, 0.3, 0.3, 0, -0.08]], 12, WORN);
  m.turned([[7.1, 0.42, 0.14, 0, -0.78], [8.6, 0.5, 0.2, 0, -0.5]], 8, WORN);
  if (horned) {
    for (const q of [-1, 1]) {
      m.rod([[q * 0.36, 9.45, 0.1], [q * 0.85, 9.75, 0.15], [q * 1.15, 10.3, 0.2], [q * 0.95, 11, 0.3], [q * 0.7, 11.35, 0.4]], (t) => 0.19 * (1 - t) + 0.015, 7, WORN);
      for (let k = 0; k < 3; k++) m.rod([[q * (0.95 + k * 0.28), 7.95 - k * 0.14, 0], [q * (1.15 + k * 0.42), 8.75 - k * 0.3, -0.1]], (t) => 0.16 * (1 - t) + 0.01, 5, WORN);
    }
    m.rod([[0, 8.45, 0.5], [0, 8.05, 0.68], [0, 7.5, 0.7]], (t) => 0.22 * (1 - t) + 0.02, 6, WORN);
  } else {
    m.turned([[9.65, 0.2, 0.2], [9.8, 0.3, 0.14], [10.05, 0.24, 0.12], [10.3, 0.05, 0.05]], 9, WORN);
    m.rod([[-0.5, 9.88, 0], [0.5, 9.88, 0]], () => 0.035, 5, STONE);
    m.rod([[0, 8.4, 0.54], [0, 7.9, 0.72], [0, 7.2, 0.78]], (t) => 0.17 * (1 - t) + 0.02, 6, WORN);
  }
  for (const q of [-1, 1]) {
    m.rod([[q * 1.18 * big, 7.6, 0], [q * 1.45 * big, 6.6, 0.35], [q * 0.95, 5.95, 1.05], [q * 0.2, 6, 1.35]], (t) => 0.42 - t * 0.16, 9, STONE);
    // Wide sleeves hang from the forearms.
    m.turned([[3.9, 0.1, 0.16, q * 1.16, 0.8], [4.7, 0.22, 0.34, q * 1.1, 0.8], [5.9, 0.24, 0.42, q * 0.95, 0.85], [6.2, 0.14, 0.3, q * 0.95, 0.85]], 9, STONE, (_i, a) => 1 + 0.1 * Math.sin(a * 4));
  }
  m.box([0, 6, 1.38], [0.26, 0.2, 0.2], STONE);
  m.rod([[0, 5.9, 1.4], [0, 6.75, 1.4]], () => 0.09, 7, WORN);
  m.box([0, 5.72, 1.4], [0.52, 0.09, 0.14], WORN);
  m.box([0, 3.6, 1.4], [0.2, 2.1, 0.07], STONE);
  for (let i = 0; i < 6; i++) m.box([0, 2.3 + i * 0.5, 1.475], [0.05, 0.12, 0.01], INLAY);
  return m.solid;
}

/** A pagoda all of stone, 14 high: seven roofs that grow smaller, with dark niches between. */
export function spireSolid(): Solid {
  const m = new Mason();
  const rings: [number, number, number][] = [[-2, 2.7, 2.7], [0.3, 2.6, 2.6], [0.32, 2.35, 2.35], [0.75, 2.3, 2.3]];
  let y = 0.75;
  const floors: [number, number, number][] = [];
  for (let i = 0; i < 7; i++) {
    const w = 1.72 - i * 0.185;
    const h = i ? 1.02 - i * 0.05 : 2.1;
    floors.push([y, w, h]);
    rings.push([y + 0.01, w, w], [y + h, w, w], [y + h + 0.16, w + 0.2, w + 0.2], [y + h + 0.24, w + 0.72 - i * 0.05, w + 0.72 - i * 0.05], [y + h + 0.36, w + 0.68 - i * 0.05, w + 0.68 - i * 0.05], [y + h + 0.68, w * 0.9, w * 0.9]);
    y += h + 0.68;
  }
  m.turned(rings, 8, STONE);
  for (const [fy, w, h] of floors) for (let k = 0; k < 8; k++) {
    const a = ((k + 1) / 8) * Math.PI * 2;
    const r = w * 0.925;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    // Every other face has a niche; eaves end in small bells.
    if (k % 2) m.box([c * r, fy + h * 0.45, s * r], [Math.abs(c) > 0.7 ? 0.05 : 0.24 - fy * 0.008, h * 0.27, Math.abs(c) > 0.7 ? 0.24 - fy * 0.008 : 0.05], DARK);
  }
  m.rod([[0, y - 0.1, 0], [0, y + 1.9, 0]], (t) => 0.1 - t * 0.07, 6, WORN);
  for (let i = 0; i < 4; i++) m.turned([[y + 0.3 + i * 0.32, 0.1, 0.1], [y + 0.38 + i * 0.32, 0.34 - i * 0.06, 0.34 - i * 0.06], [y + 0.46 + i * 0.32, 0.1, 0.1]], 8, i % 2 ? INLAY : STONE);
  return m.solid;
}

export type RuinKind = 'column' | 'fallen' | 'wall' | 'guardian' | 'shrine' | 'dais' | 'ring' | 'sage' | 'warlord' | 'spire';
export interface RuinPiece { kind: RuinKind; x: number; y: number; z: number; size: number; turn: number; tall: number }
/** One forgotten place. Nothing else stands within `reach`. `tone`: 0 mossy, 1 bare, 4 in ash, 5 in ice, 6 of sandstone. */
export interface Ruin { x: number; z: number; reach: number; tone: number; pieces: readonly RuinPiece[] }

/** One place at most in every square this wide. */
export const RUIN_CELL = 190;
type Plan = readonly (readonly [kind: RuinKind, u: number, v: number, turn: number, size: number, chance: number])[];
const PLANS: Readonly<Record<'court' | 'shrine' | 'gate' | 'statue' | 'spire', { reach: number; plan: Plan }>> = {
  court: { reach: 15, plan: [['dais', 0, 0, 0, 1, 1],
    ...Array.from({ length: 8 }, (_, k): Plan[number] => [k % 3 === 2 ? 'fallen' : 'column', Math.sin(k * 0.785 + 0.39) * 8.6, Math.cos(k * 0.785 + 0.39) * 8.6, k * 0.785 + 0.9, 1, 0.88]),
    ['guardian', -3, 12.4, 0, 1, 1], ['guardian', 3, 12.4, 0, 1, 0.8], ['wall', -8.5, -11, 0.2, 1, 0.9], ['wall', 1.5, -12.6, -0.06, 1, 0.75], ['wall', 12.8, -3, 1.5, 1, 0.7]] },
  shrine: { reach: 8, plan: [['shrine', 0, -1.5, 0, 1, 1], ['guardian', -2.7, 3.4, 0, 0.62, 1], ['guardian', 2.7, 3.4, 0, 0.62, 0.85], ['wall', -5.2, -3.6, 1.1, 0.7, 0.6], ['fallen', 5, 0.6, 1, 0.7, 0.5]] },
  gate: { reach: 12, plan: [['ring', 0, 0, 0, 1, 1], ['wall', -7.9, -0.3, 0.05, 1, 0.9], ['wall', 8, 0.4, 3.2, 1, 0.8], ['guardian', -4, 4.4, 0, 0.85, 0.8], ['guardian', 4, 4.4, 0, 0.85, 1], ['column', -3.6, -7.5, 0, 0.9, 0.8], ['column', 3.6, -7.5, 1, 0.9, 0.7], ['fallen', 0.5, -9.8, 0.5, 0.9, 0.7]] },
  statue: { reach: 13, plan: [['sage', 0, -3, 0, 1, 1], ['column', -6, 3, 0, 1, 0.9], ['column', 6, 3, 2, 1, 0.8], ['fallen', -6.8, 7.6, 1.3, 1, 0.8], ['column', 6.2, 8.6, 1, 1, 0.5], ['wall', 0.5, -9.4, 0.04, 1, 0.8]] },
  spire: { reach: 11, plan: [['spire', 0, 0, 0, 1, 1], ['guardian', -3.4, 6.8, 0, 0.8, 0.9], ['guardian', 3.4, 6.8, 0, 0.8, 0.9], ['wall', -7.6, -2.5, 1.45, 1, 0.8], ['wall', 7.8, 1, 1.66, 1, 0.6], ['fallen', 4.6, -6.5, 0.4, 0.9, 0.6]] },
};

const biome = newBiome();
const cache = new Map<number, Ruin | null>();
/** What stands in a square of the ruin grid. `free` says whether the rock of a tower is out of the way. */
function ruinOf(ix: number, iz: number, free: (x: number, z: number, r: number) => boolean): Ruin | null {
  const key = ix * 4096 + iz;
  const have = cache.get(key);
  if (have !== undefined) return have;
  const make = (): Ruin | null => {
    const rng = createRng(Math.floor(hash2(ix, iz, WORLD_SEED + 660) * 2 ** 32));
    const [roll, pick, grow] = [rng(), rng(), rng()];
    const [mx, mz] = [(ix + 0.5) * RUIN_CELL, (iz + 0.5) * RUIN_CELL];
    if (roll > 0.8 || !inWorld(mx, mz, 60)) return null;
    for (let i = 0; i < 44; i++) {
      const [x, z] = [mx + (rng() - 0.5) * (RUIN_CELL - 34), mz + (rng() - 0.5) * (RUIN_CELL - 34)];
      const turn = rng() * Math.PI * 2;
      if (Math.hypot(x, z) < 210 || wilds(x, z) < 1 || sakuraWeight(x, z) > 0 || valleyWeight(SAKURA.x - x, SAKURA.z - z) > 0) continue;
      if (Math.hypot(x - INFERNO.x, z - INFERNO.z) < 172 || Math.hypot(x - BOREAL.x, z - BOREAL.z) < 200) continue;
      const b = biomeAt(x, z, biome);
      const [hot, cold, sand] = [b.demon > 0.5, b.ice > 0.5, b.desert > 0.4];
      if (roll > (hot || cold ? 0.8 : 0.55)) return null;
      const style = pick < 0.28 ? 'court' : pick < 0.5 ? 'shrine' : pick < 0.66 ? 'gate' : pick < 0.84 ? 'statue' : 'spire';
      const { reach, plan } = PLANS[style];
      if (shoreAt(x, z).inland < reach + 14 || streamAt(x, z) < reach + 9 || pathDistance(x, z) < reach + 4 || cragAt(x, z) > (hot ? 90 : 24) || (hot && gorgeLine(x, z) < 0.13)) continue;
      if (!free(x, z, reach)) continue;
      const lie = bed(x, z, reach * 0.75, reach * (hot ? 0.42 : 0.24));
      if (lie === null) continue;
      const tone = hot ? 4 : cold ? 5 : sand ? 6 : b.steppe + b.savanna + b.alpine > 0.4 ? 1 : 0;
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const pieces: RuinPiece[] = [];
      for (const [kind, u, v, yaw, size, chance] of plan) {
        if (rng() > chance) continue;
        const [px, pz] = [x + u * c + v * s, z - u * s + v * c];
        const big = size * (kind === 'sage' ? 1.05 + grow * 0.55 : kind === 'spire' ? 1 + grow * 0.5 : 1);
        const r = kind === 'dais' ? 5.6 : kind === 'sage' || kind === 'spire' ? 2.2 * big : kind === 'wall' || kind === 'fallen' ? 1.6 : 0.5;
        let [lo, hi] = [Infinity, -Infinity];
        for (let k = 0; k < 8; k++) {
          const h = heightAt(px + Math.cos(k * 0.785) * r, pz + Math.sin(k * 0.785) * r);
          [lo, hi] = [Math.min(lo, h), Math.max(hi, h)];
        }
        if (lavaAt(px, pz) > 0 || riftAt(px, pz) > 0) continue;
        // What stood on a cleft has long gone down it.
        if (hi - lo > 2.3) continue;
        // Terraces were levelled at their highest point; everything else sank where the ground gave way.
        const y = kind === 'dais' ? Math.max(hi, heightAt(px, pz)) - 0.12 : kind === 'sage' || kind === 'spire' || kind === 'ring' || kind === 'shrine' ? lerp(lo, hi, 0.75) : lo - 0.05;
        pieces.push({ kind: kind === 'sage' && hot ? 'warlord' : kind, x: px, y, z: pz, size: big, turn: turn + yaw, tall: kind === 'column' ? 0.35 + rng() * 0.95 : big });
      }
      return { x, z, reach, tone, pieces };
    }
    return null;
  };
  const ruin = make();
  cache.set(key, ruin);
  return ruin;
}

/** Every ruin that reaches into this square, `gap` metres around it included. */
export function ruinsNear(x0: number, z0: number, size: number, gap: number, free: (x: number, z: number, r: number) => boolean): Ruin[] {
  const out: Ruin[] = [];
  const at = (v: number) => Math.floor(v / RUIN_CELL);
  for (let iz = at(z0 - gap); iz <= at(z0 + size + gap); iz++) for (let ix = at(x0 - gap); ix <= at(x0 + size + gap); ix++) {
    const r = ruinOf(ix, iz, free);
    if (r && r.x > x0 - gap && r.x < x0 + size + gap && r.z > z0 - gap && r.z < z0 + size + gap) out.push(r);
  }
  return out;
}
