import { WATER_Y } from './constants';
import { clamp, lerp } from './math';
import { RELIEF, RELIEF_COURSES, RELIEF_POOLS, RELIEF_WET } from './relief-data';

/**
 * The shape of the land: mountains that rose and were worn down by water, made once by tools/land.ts. Every client and
 * the server read the same heights, so nothing has to be simulated while playing.
 */
export const LAND = { west: -3584, north: -2880, cell: 8, cols: 852, rows: 776 } as const;
const { west, north, cell, cols, rows } = LAND;
const digit = (c: number): number => (c > 96 ? c - 71 : c === 95 ? 63 : c > 64 ? c - 65 : c > 47 ? c + 4 : 62);

let grid: Int16Array | undefined;
function unpack(): Int16Array {
  const out = new Int16Array(cols * rows);
  let same = 0;
  for (let k = 0, i = 0; k < out.length; k++) {
    let code = 0;
    if (same > 0) same--;
    else if (i < RELIEF.length) {
      const c = RELIEF.charCodeAt(i++);
      if (c === 45) same = digit(RELIEF.charCodeAt(i++));
      else if (c === 95) { code = digit(RELIEF.charCodeAt(i)) * 64 + digit(RELIEF.charCodeAt(i + 1)); i += 2; } else code = digit(c);
    }
    const [a, b] = [k % cols ? out[k - 1]! : 0, k >= cols ? out[k - cols]! : 0];
    const c = k % cols && k >= cols ? out[k - cols - 1]! : 0;
    const guess = c >= Math.max(a, b) ? Math.min(a, b) : c <= Math.min(a, b) ? Math.max(a, b) : a + b - c;
    out[k] = guess + (code & 1 ? -(code + 1) / 2 : code / 2);
  }
  return (grid = out);
}

const ground = { y: 0, slope: 0 };
/** Height of the land and how steeply it lies. The result is reused by the next call. */
export function reliefAt(x: number, z: number): Readonly<typeof ground> {
  const g = grid ?? unpack();
  const gx = clamp((x - west) / cell - 0.5, 1, cols - 2.001);
  const gz = clamp((z - north) / cell - 0.5, 1, rows - 2.001);
  const [i, j] = [Math.floor(gx), Math.floor(gz)];
  const [u, v] = [gx - i, gz - j];
  // A cubic spline: no edge of the grid shows in the ground.
  const [p, q] = [1 - u, 1 - v];
  const [u0, u1, u2, u3] = [p * p * p / 6, (3 * u * u * u - 6 * u * u + 4) / 6, (1 + 3 * u + 3 * u * u - 3 * u * u * u) / 6, u * u * u / 6];
  const [v0, v1, v2, v3] = [q * q * q / 6, (3 * v * v * v - 6 * v * v + 4) / 6, (1 + 3 * v + 3 * v * v - 3 * v * v * v) / 6, v * v * v / 6];
  const [d0, d1, d2, d3] = [-p * p / 2, (3 * u * u - 4 * u) / 2, (1 + 2 * u - 3 * u * u) / 2, u * u / 2];
  const [e0, e1, e2, e3] = [-q * q / 2, (3 * v * v - 4 * v) / 2, (1 + 2 * v - 3 * v * v) / 2, v * v / 2];
  let [y, sx, sz] = [0, 0, 0];
  for (let b = 0; b < 4; b++) {
    const k = (j - 1 + b) * cols + i;
    const [a, c, d, f] = [g[k - 1]!, g[k]!, g[k + 1]!, g[k + 2]!];
    const row = a * u0 + c * u1 + d * u2 + f * u3;
    const w = b === 0 ? v0 : b === 1 ? v1 : b === 2 ? v2 : v3;
    y += row * w;
    sx += (a * d0 + c * d1 + d * d2 + f * d3) * w;
    sz += row * (b === 0 ? e0 : b === 1 ? e1 : b === 2 ? e2 : e3);
  }
  ground.y = y / 4;
  ground.slope = Math.hypot(sx, sz) / (4 * cell);
  return ground;
}

const [WIDE, TALL] = [Math.ceil(cols / 4), Math.ceil(rows / 4)];
let damp: Uint8Array | undefined;
const both = { wet: 0, ice: 0 };
/** How much water passes through a place, 0..1, and how much of a glacier lies on it. The result is reused. */
export function moistureAt(x: number, z: number): Readonly<typeof both> {
  if (!damp) {
    damp = new Uint8Array(WIDE * TALL);
    for (let i = 0, k = 0; i < RELIEF_WET.length; i++) {
      if (RELIEF_WET[i] === '(') {
        const end = RELIEF_WET.indexOf(')', i);
        k += parseInt(RELIEF_WET.slice(i + 1, end), 36);
        i = end;
      } else damp[k++] = digit(RELIEF_WET.charCodeAt(i));
    }
  }
  const gx = clamp((x - west) / (cell * 4) - 0.5, 0, WIDE - 1.001);
  const gz = clamp((z - north) / (cell * 4) - 0.5, 0, TALL - 1.001);
  const k = Math.floor(gz) * WIDE + Math.floor(gx);
  const [u, v] = [gx % 1, gz % 1];
  const [a, b, c, d] = [damp[k]!, damp[k + 1]!, damp[k + WIDE]!, damp[k + WIDE + 1]!];
  const mix = (p: number, q: number, r: number, s: number) => lerp(lerp(p, q, u), lerp(r, s, u), v) / 7;
  both.wet = mix(a >> 3, b >> 3, c >> 3, d >> 3);
  both.ice = mix(a & 7, b & 7, c & 7, d & 7);
  return both;
}

/** One point of a stream: where, level of its surface, half its width. */
export type Flow = readonly [x: number, z: number, y: number, half: number];
let read: { water: Flow[][]; lava: Flow[][] } | undefined;
/** Every stream from its spring down. Those that run at the level of the sea are rivers one can swim in. */
export function courses(): { readonly water: readonly (readonly Flow[])[]; readonly lava: readonly (readonly Flow[])[] } {
  if (read) return read;
  read = { water: [], lava: [] };
  for (const text of RELIEF_COURSES ? RELIEF_COURSES.split(',') : []) {
    const lava = text[0] === 'L';
    const n = (lava ? text.slice(1) : text).split(' ').map((v) => parseInt(v, 36));
    const line: Flow[] = [];
    let [x, z, y] = [0, 0, 0];
    for (let i = 0; i < n.length; i += 4) {
      x += n[i]!;
      z += n[i + 1]!;
      y += n[i + 2]!;
      line.push([x, z, y / 10, n[i + 3]! / 10]);
    }
    (lava ? read.lava : read.water).push(line);
  }
  return read;
}
/** Lakes that lie above the level of the sea: kind 0 is water, 1 is ice, 2 lava. */
export const POOLS = RELIEF_POOLS;
export const isHigh = (y: number): boolean => y > WATER_Y + 0.35;
