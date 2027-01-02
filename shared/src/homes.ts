import { CHUNK, WATER_Y, WORLD_SIZE, inWorld } from './constants';
import { waterNear } from './lands';
import { chunkProps, Kind, PROP_STRIDE, towers } from './props';
import { roadDistance, valleyWeight } from './river-valley';
import { SAKURA, sakuraBoxes, sakuraWeight } from './sanctuary';
import { GATE, PAGODA, PAVILION, TEAHOUSE, heightAt, outletDistance, pathDistance, pondShore, type Seat } from './terrain';

/** Side of one square of a house, in metres, and the height of its walls. */
export const CELL = 2;
export const WALL = 2.6;
/** The floor lies this far above the highest ground under it, clear of grass and damp. */
export const RAISE = 0.36;
/** How far the eaves reach past the walls. */
export const EAVES = 0.75;
/** Longest posts under a floor. */
const STILTS = 3;
const MAX_HOMES = 5;
const MAX_PIECES = 240;
const SPAN = 24;

/** `floor` and `roof` fill a square, `wall` to `rail` stand on an edge, `stairs` lead off a floor, the rest is furniture. */
export const PIECES = ['floor', 'wall', 'window', 'door', 'rail', 'stairs', 'roof', 'bed', 'chair', 'table', 'shelf', 'rug', 'lantern', 'lamp', 'stove', 'workbench', 'kiln', 'range', 'kitchen', 'anvil', 'generator', 'throne'] as const;
export type PieceKind = (typeof PIECES)[number];
/**
 * One part of a house. `i`, `j` is its square. `r` on an edge: 0 the west side, 1 the north side of the square;
 * for stairs the side they leave by, and for furniture quarter turns.
 */
export interface Piece { k: PieceKind; i: number; j: number; r: number }
/** Square (0, 0) is centred on x, z. Floors lie at y. */
export interface Home { x: number; y: number; z: number; yaw: number; pieces: Piece[] }

export const isEdge = (k: PieceKind): boolean => k === 'wall' || k === 'window' || k === 'door' || k === 'rail';
/** What may also stand in the open, on the bare ground. */
export const OUTDOOR: readonly PieceKind[] = ['stove', 'lantern', 'lamp', 'workbench', 'kiln', 'anvil', 'generator', 'chair', 'table'];
/** What clears the plants it stands on. */
export const grounded = (k: PieceKind): boolean => k === 'floor' || (k !== 'lantern' && k !== 'lamp' && OUTDOOR.includes(k));
const BEARING: readonly PieceKind[] = ['wall', 'window', 'door'];
/** Directions of stairs and furniture: +x, +z, -x, -z. */
export const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

/** Two pieces with the same slot cannot both stand. */
export function slot(p: Piece): string {
  if (isEdge(p.k)) return `e${p.i},${p.j},${p.r}`;
  if (p.k === 'stairs') return `s${p.i},${p.j},${p.r}`;
  const group = p.k === 'floor' ? 'f' : p.k === 'roof' ? 'r' : p.k === 'lantern' || p.k === 'lamp' ? 'l' : p.k === 'rug' ? 'g' : 'u';
  return `${group}${p.i},${p.j}`;
}

/** World position of a point in the house's own axes. */
export function out(h: Home, u: number, v: number): [x: number, z: number] {
  const [s, c] = [Math.sin(h.yaw), Math.cos(h.yaw)];
  return [h.x + u * c + v * s, h.z - u * s + v * c];
}
/** And back. */
export function into(h: Home, x: number, z: number): [u: number, v: number] {
  const [s, c] = [Math.sin(h.yaw), Math.cos(h.yaw)];
  const [dx, dz] = [x - h.x, z - h.z];
  return [dx * c - dz * s, dx * s + dz * c];
}

const has = (h: Home, k: PieceKind, i: number, j: number): boolean => h.pieces.some((p) => p.k === k && p.i === i && p.j === j);
/** The two squares an edge lies between. */
const beside = (p: Piece): [number, number][] => [[p.i, p.j], p.r ? [p.i, p.j - 1] : [p.i - 1, p.j]];
export const edgesOf = (i: number, j: number): [number, number, number][] => [[i, j, 0], [i, j, 1], [i + 1, j, 0], [i, j + 1, 1]];
const walled = (h: Home, i: number, j: number): boolean =>
  edgesOf(i, j).some(([a, b, r]) => h.pieces.some((p) => BEARING.includes(p.k) && p.i === a && p.j === b && p.r === r));
/** A roof square rests on its own walls, or on those of a square beside it. */
const carried = (h: Home, i: number, j: number): boolean => {
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (walled(h, i + a, j + b)) return true;
  return false;
};

/** Why something cannot be built, in words the client translates. */
export type Problem = 'taken' | 'needFloor' | 'needWall' | 'holds' | 'joinFloor' | 'steep' | 'wet' | 'inWay' | 'sacred' | 'limit';

/** Lowest and highest ground under a square. */
export function groundUnder(h: Home, i: number, j: number): [low: number, high: number] {
  let [low, high] = [Infinity, -Infinity];
  for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
    const y = heightAt(...out(h, (i + a / 4) * CELL, (j + b / 4) * CELL));
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  return [low, high];
}

const propCache = new Map<string, Float32Array>();
/** Trees and rocks of a chunk; kept, because building and gathering ask for them all the time. */
export function propsNear(cx: number, cz: number): Float32Array {
  const key = `${cx},${cz}`;
  let p = propCache.get(key);
  if (!p) {
    if (propCache.size > 60) propCache.clear();
    propCache.set(key, (p = chunkProps(cx, cz)));
  }
  return p;
}
/** Names a tree or rock. */
export const propKey = (x: number, z: number): string => `${Math.round(x * 20)},${Math.round(z * 20)}`;

/** Checks the ground itself. `gone` names what has been felled. */
function site(h: Home, i: number, j: number, gone: ReadonlySet<string>): Problem | null {
  const [x, z] = out(h, i * CELL, j * CELL);
  if (!inWorld(x, z, 20)) return 'sacred';
  // Old places stay as they are.
  if (sakuraWeight(x, z) > 0.02 || pathDistance(x, z) < 2.6 || pondShore(x, z) < 1.25 || outletDistance(x, z) < 3.5) return 'sacred';
  if ([[GATE, 10], [PAGODA, 12], [TEAHOUSE, 11], [PAVILION, 7]].some(([l, r]) => Math.hypot(x - (l as typeof GATE).x, z - (l as typeof GATE).z) < (r as number))) return 'sacred';
  const [lx, lz] = [SAKURA.x - x, SAKURA.z - z];
  if (valleyWeight(lx, lz) > 0 && (roadDistance(lx, lz) < 3.5 || sakuraBoxes().some((b) => Math.abs(b[0] - lx) < b[3] + 2.5 && Math.abs(b[2] - lz) < b[5] + 2.5))) return 'sacred';
  const [low] = groundUnder(h, i, j);
  if (low < WATER_Y + 0.25 || waterNear(x, z, 8).edge < 1.2) return 'wet';
  const all = towers();
  for (let k = 0; k < all.length; k += PROP_STRIDE) if (Math.hypot(all[k]! - x, all[k + 2]! - z) < all[k + 3]! * 1.05 + 1.6) return 'inWay';
  const [cx, cz] = [Math.floor(x / CHUNK), Math.floor(z / CHUNK)];
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
    const p = propsNear(cx + a, cz + b);
    for (let k = 0; k < p.length; k += PROP_STRIDE) {
      // Low shrubs and pebbles simply make room.
      if (!small(p, k) && covers(h, i, j, p, k, 0) && !gone.has(propKey(p[k]!, p[k + 2]!))) return 'inWay';
    }
  }
  return null;
}
/** Shrubs and pebbles: gone without a blow when something is built on them. */
export const small = (p: Float32Array, k: number): boolean => p[k + 3]! < (p[k + 6] === Kind.rock ? 0.4 : 0.3);

/** True when a point lies under one of the floors, with this much margin. */
export function underFloor(homes: readonly Home[], x: number, z: number, margin = 0): boolean {
  return homes.some((h) => {
    if (Math.abs(h.x - x) > 60 || Math.abs(h.z - z) > 60) return false;
    const [u, v] = into(h, x, z);
    return h.pieces.some((p) => p.k === 'floor' && Math.abs(u - p.i * CELL) < 1 + margin && Math.abs(v - p.j * CELL) < 1 + margin);
  });
}

/** Everything that grew where houses stand now, by name. It stays away for as long as they do. */
export function cleared(homes: readonly Home[]): Set<string> {
  const out_ = new Set<string>();
  for (const h of homes) for (const q of h.pieces) {
    if (!grounded(q.k)) continue;
    const [x, z] = out(h, q.i * CELL, q.j * CELL);
    const [cx, cz] = [Math.floor(x / CHUNK), Math.floor(z / CHUNK)];
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      if (Math.max(Math.abs((cx + a + 0.5) * CHUNK - x), Math.abs((cz + b + 0.5) * CHUNK - z)) > CHUNK / 2 + 6) continue;
      const p = propsNear(cx + a, cz + b);
      for (let k = 0; k < p.length; k += PROP_STRIDE) if (covers(h, q.i, q.j, p, k, 0.35)) out_.add(propKey(p[k]!, p[k + 2]!));
    }
  }
  return out_;
}
/** Whether a tree or rock reaches into a square. */
function covers(h: Home, i: number, j: number, p: Float32Array, k: number, margin: number): boolean {
  const [u, v] = into(h, p[k]!, p[k + 2]!);
  const r = (p[k + 6]! >= Kind.rock ? 0.85 : 0.3) * p[k + 3]! + margin;
  return Math.hypot(Math.max(0, Math.abs(u - i * CELL) - 1), Math.max(0, Math.abs(v - j * CELL) - 1)) < r;
}

/** Where a new piece would go when somebody points at x, z. `home` is null for a new house. */
export interface Plan { home: Home; fresh: boolean; piece: Piece; problem: Problem | null }

/** Finds the place for a piece nearest to the spot pointed at, and says whether it may stand there. */
export function plan(homes: readonly Home[], k: PieceKind, x: number, z: number, yaw: number, turn: number, gone: ReadonlySet<string>): Plan {
  let home: Home | null = null;
  let best = k === 'floor' || OUTDOOR.includes(k) ? 5 : 9;
  for (const h of homes) {
    const [u, v] = into(h, x, z);
    for (const p of h.pieces) {
      const d = Math.max(Math.abs(u - p.i * CELL), Math.abs(v - p.j * CELL));
      if (d < best) [home, best] = [h, d];
    }
  }
  const fresh = !home;
  // A new house stands the way its builder faces, in steps of 15 degrees.
  const step = Math.PI / 12;
  const near = (v: number) => Math.round(v * 4) / 4;
  const h: Home = home ?? { x: near(x), z: near(z), y: 0, yaw: Math.round(yaw / step) * step + turn * step, pieces: [] };
  const [u, v] = into(h, x, z);
  const piece = place(h, k, u / CELL, v / CELL, turn);
  const floors = h.pieces.some((p) => p.k === 'floor');
  if (!floors) h.y = groundUnder(h, piece.i, piece.j)[1] + RAISE;
  const problem = fresh && homes.length >= MAX_HOMES ? 'limit' : allowed(h, piece, gone);
  return { home: h, fresh, piece, problem };
}

/** Snaps a point, in squares, to the slot of a piece. */
function place(h: Home, k: PieceKind, u: number, v: number, turn: number): Piece {
  // Adding zero turns -0 into 0.
  const [i, j] = [Math.round(u) + 0, Math.round(v) + 0];
  const r = ((turn % 4) + 4) % 4;
  if (isEdge(k)) {
    // The nearest edge, rather one that belongs to a floor.
    let piece: Piece = { k, i, j, r: 0 };
    let best = Infinity;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) for (const side of [0, 1]) {
      const p: Piece = { k, i: i + a, j: j + b, r: side };
      const d = Math.hypot(u - p.i + (side ? 0 : 0.5), v - p.j + (side ? 0.5 : 0)) + (beside(p).some(([c, e]) => has(h, 'floor', c, e)) ? 0 : 0.6) + (h.pieces.some((q) => slot(q) === slot(p)) ? 0.55 : 0);
      if (d < best) [piece, best] = [p, d];
    }
    return piece;
  }
  if (k === 'stairs') {
    let piece: Piece = { k, i, j, r: 0 };
    let best = Infinity;
    for (const f of h.pieces) {
      if (f.k !== 'floor') continue;
      SIDES.forEach(([a, b], side) => {
        if (has(h, 'floor', f.i + a, f.j + b)) return;
        const d = Math.hypot(u - f.i - a * 0.75, v - f.j - b * 0.75);
        if (d < best) [piece, best] = [{ k, i: f.i, j: f.j, r: side }, d];
      });
    }
    return piece;
  }
  if (k !== 'floor' && k !== 'roof') return { k, i, j, r };
  // Rather a free square next to the one pointed at than none at all.
  let piece: Piece = { k, i, j, r: 0 };
  let best = Infinity;
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
    const p: Piece = { k, i: i + a, j: j + b, r: 0 };
    const good = !has(h, k, p.i, p.j) && (k === 'floor' ? !h.pieces.some((q) => q.k === 'floor') || SIDES.some(([c, e]) => has(h, 'floor', p.i + c, p.j + e)) : carried(h, p.i, p.j));
    const d = Math.hypot(u - p.i, v - p.j) + (good ? 0 : 1.1);
    if (d < best) [piece, best] = [p, d];
  }
  return piece;
}

function allowed(h: Home, p: Piece, gone: ReadonlySet<string>): Problem | null {
  const key = slot(p);
  if (h.pieces.some((q) => slot(q) === key)) return 'taken';
  if (h.pieces.length >= MAX_PIECES || Math.abs(p.i) > SPAN || Math.abs(p.j) > SPAN) return 'limit';
  const on = has(h, 'floor', p.i, p.j);
  if (p.k === 'floor') {
    if (h.pieces.some((q) => q.k === 'floor') && !SIDES.some(([a, b]) => has(h, 'floor', p.i + a, p.j + b))) return 'joinFloor';
    const bad = site(h, p.i, p.j, gone);
    if (bad) return bad;
    const [low, high] = groundUnder(h, p.i, p.j);
    return high > h.y - 0.08 || h.y - low > STILTS ? 'steep' : null;
  }
  if (isEdge(p.k)) return beside(p).some(([a, b]) => has(h, 'floor', a, b)) ? null : 'needFloor';
  if (p.k === 'roof') return carried(h, p.i, p.j) ? null : 'needWall';
  if (p.k === 'stairs') {
    const [a, b] = SIDES[p.r]!;
    return !on ? 'needFloor' : has(h, 'floor', p.i + a, p.j + b) ? 'taken' : null;
  }
  if (on) return null;
  if (!OUTDOOR.includes(p.k)) return 'needFloor';
  const bad = site(h, p.i, p.j, gone);
  if (bad) return bad;
  const [low, high] = groundUnder(h, p.i, p.j);
  return high - low > 0.9 ? 'steep' : null;
}

/** Why a piece cannot be taken away: something rests on it. */
export function removable(h: Home, piece: Piece): Problem | null {
  const rest: Home = { ...h, pieces: h.pieces.filter((p) => p !== piece) };
  if (piece.k === 'floor') {
    if (edgesOf(piece.i, piece.j).some(([a, b, r]) => rest.pieces.some((p) => isEdge(p.k) && p.i === a && p.j === b && p.r === r && !beside(p).some(([c, d]) => has(rest, 'floor', c, d))))) return 'holds';
    if (rest.pieces.some((p) => p.k !== 'roof' && !isEdge(p.k) && p.i === piece.i && p.j === piece.j)) return 'holds';
  }
  if (BEARING.includes(piece.k) && rest.pieces.some((p) => p.k === 'roof' && !carried(rest, p.i, p.j))) return 'holds';
  return null;
}

/** The piece somebody points at: furniture first, then walls, roofs and floors. */
export function pointed(homes: readonly Home[], x: number, z: number): { home: Home; piece: Piece } | null {
  let best = 1.5;
  let found: { home: Home; piece: Piece } | null = null;
  for (const home of homes) {
    const [u, v] = into(home, x, z);
    for (const piece of home.pieces) {
      const [a, b, extra] = isEdge(piece.k) ? [piece.i - (piece.r ? 0 : 0.5), piece.j - (piece.r ? 0.5 : 0), 0]
        : piece.k === 'stairs' ? [piece.i + SIDES[piece.r]![0], piece.j + SIDES[piece.r]![1], 0] : [piece.i, piece.j, piece.k === 'roof' ? 0.5 : piece.k === 'floor' ? 0.7 : piece.k === 'rug' ? 0.4 : 0.1];
      const d = Math.hypot(u - a * CELL, v - b * CELL) + extra;
      if (d < best && (piece.k !== 'floor' || d - extra < 1.2)) [found, best] = [{ home, piece }, d];
    }
  }
  return found;
}

/** Rooms inside old buildings lie this high above the world, where nothing else is. */
export const ROOM_Y = 400;
export const indoors = (y: number): boolean => y > ROOM_Y - 20;
/** Height something stands at: the floor, or the ground outside. */
export const levelAt = (h: Home, i: number, j: number): number => (indoors(h.y) || has(h, 'floor', i, j) ? h.y : heightAt(...out(h, i * CELL, j * CELL)));

/** How a flight of stairs runs: height to overcome and length on the ground. */
export function flight(h: Home, p: Piece): { drop: number; run: number } {
  const [a, b] = SIDES[p.r]!;
  let drop = 0;
  let run = 0.5;
  // The ground may fall away under the steps, so the foot is looked for twice.
  for (let k = 0; k < 4; k++) {
    drop = Math.max(0.15, h.y - heightAt(...out(h, p.i * CELL + a * (1 + run), p.j * CELL + b * (1 + run))));
    run = Math.min(6, Math.max(0.5, drop * 1.35));
  }
  return { drop, run };
}

export interface Shell { positions: Float32Array; indices: Uint32Array }
/** Spacing of the roof's grid. */
const GRID = 0.25;
/** Hipped roofs over any outline: every point rises with its distance to the eaves, and corners sweep up. In the house's own axes. */
export function roofShell(h: Home): Shell | null {
  const cells = h.pieces.filter((p) => p.k === 'roof');
  if (!cells.length) return null;
  const [i0, i1] = [Math.min(...cells.map((p) => p.i)), Math.max(...cells.map((p) => p.i))];
  const [j0, j1] = [Math.min(...cells.map((p) => p.j)), Math.max(...cells.map((p) => p.j))];
  const pad = EAVES / GRID;
  const per = CELL / GRID;
  const [w, d] = [(i1 - i0 + 1) * per + pad * 2 + 1, (j1 - j0 + 1) * per + pad * 2 + 1];
  // Squares of the grid that are roofed, then how far each of its points lies inside.
  const on = new Uint8Array((w - 1) * (d - 1));
  for (const p of cells) {
    const [a, b] = [(p.i - i0) * per, (p.j - j0) * per];
    for (let z = b; z < b + per + pad * 2; z++) on.fill(1, z * (w - 1) + a, z * (w - 1) + a + per + pad * 2);
  }
  const at = (x: number, z: number): number => (x < 0 || z < 0 || x >= w - 1 || z >= d - 1 ? 0 : on[z * (w - 1) + x]!);
  const far = w + d;
  const deep = new Float32Array(w * d).fill(far);
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) if (!(at(x, z) && at(x - 1, z) && at(x, z - 1) && at(x - 1, z - 1))) deep[z * w + x] = 0;
  const relax = (x: number, z: number, list: readonly (readonly [number, number])[]) => {
    for (const [a, b] of list) {
      const [p, q] = [x + a, z + b];
      if (p >= 0 && q >= 0 && p < w && q < d) deep[z * w + x] = Math.min(deep[z * w + x]!, deep[q * w + p]! + 1);
    }
  };
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) relax(x, z, [[-1, 0], [-1, -1], [0, -1], [1, -1]]);
  for (let z = d - 1; z >= 0; z--) for (let x = w - 1; x >= 0; x--) relax(x, z, [[1, 0], [1, 1], [0, 1], [-1, 1]]);
  const SWEEP = 1.5 / GRID;
  const reach = (x: number, z: number, a: number, b: number): number => {
    let n = 0;
    while (n < SWEEP && at(x + (a < 0 ? -n - 1 : a ? n : 0) , z + (b < 0 ? -n - 1 : b ? n : 0)) | (a ? at(x + (a < 0 ? -n - 1 : n), z - 1) : at(x - 1, z + (b < 0 ? -n - 1 : n)))) n++;
    return n;
  };
  const pos: number[] = [];
  const name = new Int32Array(w * d).fill(-1);
  const idx: number[] = [];
  const point = (x: number, z: number): number => {
    const o = z * w + x;
    if (name[o]! >= 0) return name[o]!;
    const m = deep[o]! * GRID;
    const cx = Math.min(reach(x, z, 1, 0), reach(x, z, -1, 0)) / SWEEP;
    const cz = Math.min(reach(x, z, 0, 1), reach(x, z, 0, -1)) / SWEEP;
    const lift = 0.34 * Math.max(0, 1 - cx) ** 2 * Math.max(0, 1 - cz) ** 2;
    pos.push(i0 * CELL - 1 - EAVES + x * GRID, h.y + WALL - 0.28 + 0.4 * m + 0.075 * m * m + lift, j0 * CELL - 1 - EAVES + z * GRID);
    return (name[o] = pos.length / 3 - 1);
  };
  for (let z = 0; z < d - 1; z++) for (let x = 0; x < w - 1; x++) {
    if (!at(x, z)) continue;
    const [a, b, c, e] = [point(x, z), point(x + 1, z), point(x, z + 1), point(x + 1, z + 1)];
    // The diagonal follows the hip, so edges between two slopes stay crisp.
    const along = Math.abs(deep[z * w + x]! - deep[(z + 1) * w + x + 1]!) > Math.abs(deep[z * w + x + 1]! - deep[(z + 1) * w + x]!);
    if (along) idx.push(a, c, e, a, e, b);
    else idx.push(a, c, b, b, c, e);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

/** Collision box in the house's own axes: centre, then half sizes. `thin` ones do not stop the camera. */
export interface Brick { x: number; y: number; z: number; hx: number; hy: number; hz: number; thin?: boolean }
/** Everything solid of a house, apart from the roof. Stairs come as the corners of a wedge. */
export function homeBricks(h: Home): { bricks: Brick[]; wedges: number[][] } {
  const bricks: Brick[] = [];
  const wedges: number[][] = [];
  for (const p of h.pieces) {
    const [x, z] = [p.i * CELL, p.j * CELL];
    const y = levelAt(h, p.i, p.j);
    /** Along the edge, height of the middle, half length, half height. */
    const edge = (s: number, mid: number, hl: number, hh: number, thin = false, half = 0.08) =>
      bricks.push(p.r ? { x: x + s, y: h.y + mid, z: z - 1, hx: hl, hy: hh, hz: half, thin } : { x: x - 1, y: h.y + mid, z: z + s, hx: half, hy: hh, hz: hl, thin });
    const turned = (hx: number, hz: number): [number, number] => (p.r % 2 ? [hz, hx] : [hx, hz]);
    switch (p.k) {
      case 'floor': {
        const depth = Math.min(STILTS, h.y - groundUnder(h, p.i, p.j)[0]) / 2 + 0.1;
        bricks.push({ x, y: h.y - depth, z, hx: 1, hy: depth, hz: 1 });
        break;
      }
      case 'wall': case 'window': edge(0, WALL / 2, 1, WALL / 2); break;
      case 'door':
        for (const s of [-1, 1]) edge(s * 0.85, WALL / 2, 0.17, WALL / 2);
        edge(0, 2.4, 0.7, 0.2);
        break;
      case 'rail': edge(0, 0.45, 1, 0.45, true, 0.05); break;
      case 'stairs': {
        const { drop, run } = flight(h, p);
        const [a, b] = SIDES[p.r]!;
        const pts: number[] = [];
        for (const s of [-0.75, 0.75]) for (const [o, v] of [[1, 0], [1, -drop - 0.3], [1 + run, -drop - 0.3], [1 + run, -drop + 0.02]] as const) pts.push(x + a * o - b * s, h.y + v, z + b * o + a * s);
        wedges.push(pts);
        break;
      }
      case 'stove': bricks.push({ x, y: y + 0.3, z, hx: 0.5, hy: 0.3, hz: 0.5, thin: true }); break;
      case 'bed': { const [hx, hz] = turned(0.95, 0.5); bricks.push({ x, y: y + 0.18, z, hx, hy: 0.18, hz, thin: true }); break; }
      case 'table': {
        const [hx, hz] = turned(0.5, 0.34);
        bricks.push({ x, y: y + 0.36, z, hx, hy: 0.36, hz, thin: true });
        break;
      }
      case 'chair': case 'throne': bricks.push({ x, y: y + 0.22, z, hx: p.k === 'chair' ? 0.24 : 0.5, hy: 0.22, hz: p.k === 'chair' ? 0.24 : 0.32, thin: true }); break;
      case 'shelf': case 'workbench': case 'kitchen': case 'range': {
        const s = SOLID[p.k];
        const [hx, hz] = turned(s[0], s[2]);
        const [dx, dz] = facing(p, 0, s[3]);
        bricks.push({ x: x + dx, y: y + s[1], z: z + dz, hx, hy: s[1], hz, thin: true });
        break;
      }
      case 'kiln': bricks.push({ x, y: y + 0.8, z, hx: 0.68, hy: 0.8, hz: 0.68, thin: true }); break;
      case 'anvil': bricks.push({ x, y: y + 0.4, z, hx: 0.34, hy: 0.4, hz: 0.34, thin: true }); break;
      case 'generator': bricks.push({ x, y: y + 0.6, z, hx: 0.6, hy: 0.6, hz: 0.6, thin: true }); break;
      case 'lantern': case 'lamp': { const [lx, lz] = lanternSpot(p); bricks.push({ x: lx, y: y + 0.5, z: lz, hx: 0.14, hy: 0.5, hz: 0.14, thin: true }); break; }
    }
  }
  return { bricks, wedges };
}
/** Half width, half height, half depth and how far back in its square: things that stand against a wall. */
const SOLID = { shelf: [0.8, 0.9, 0.2, -0.72], workbench: [0.85, 0.42, 0.38, -0.3], kitchen: [0.95, 0.45, 0.36, -0.56], range: [0.7, 0.42, 0.42, -0.45] } as const;
/** A point beside a piece that looks along +z when it is not turned, in the house's axes. */
export function facing(p: Piece, a: number, b: number): [number, number] {
  const t = (-p.r * Math.PI) / 2;
  const [s, c] = [Math.round(Math.sin(t)), Math.round(Math.cos(t))];
  return [a * c + b * s, -a * s + b * c];
}
/** Places to sit in a house. Chairs have a back, so one gets up forwards; tea is served at tables only. */
export function homeSeats(h: Home): Seat[] {
  return h.pieces.flatMap((p) => {
    const list = p.k === 'chair' || p.k === 'throne' ? [[0, 0, 0]] : p.k === 'table' ? [[0, 0.74, Math.PI], [0, -0.74, 0]] : [];
    return list.map(([a, b, turn]) => {
      const [u, v] = facing(p, a!, b!);
      const [x, z] = out(h, p.i * CELL + u, p.j * CELL + v);
      return { x, z, y: levelAt(h, p.i, p.j), yaw: h.yaw - (p.r * Math.PI) / 2 + turn!, back: p.k !== 'table', tea: p.k === 'table' };
    });
  });
}
/** Lanterns stand in a corner of their square. */
export const lanternSpot = (p: Piece): [number, number] => [p.i * CELL + [0.68, -0.68, -0.68, 0.68][p.r]!, p.j * CELL + [0.68, 0.68, -0.68, -0.68][p.r]!];

/** Checks houses from storage or the network. */
export function readHomes(v: unknown): Home[] | null {
  if (!Array.isArray(v) || v.length > MAX_HOMES) return null;
  const fine = (n: unknown, reach: number): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= reach;
  const homes: Home[] = [];
  for (const raw of v as Record<string, unknown>[]) {
    if (typeof raw !== 'object' || raw === null) return null;
    const { x, y, z, yaw, pieces } = raw;
    if (!fine(x, WORLD_SIZE / 2) || !fine(y, 1000) || !fine(z, WORLD_SIZE / 2) || !fine(yaw, 100) || !Array.isArray(pieces) || pieces.length > MAX_PIECES) return null;
    const h: Home = { x, y, z, yaw, pieces: [] };
    const taken = new Set<string>();
    for (const q of pieces as Record<string, unknown>[]) {
      if (typeof q !== 'object' || q === null || !PIECES.includes(q.k as PieceKind) || ![q.i, q.j].every((n) => Number.isInteger(n) && fine(n, SPAN)) || ![0, 1, 2, 3].includes(q.r as number)) return null;
      const p = { k: q.k, i: q.i, j: q.j, r: q.r } as Piece;
      if (taken.has(slot(p))) return null;
      taken.add(slot(p));
      h.pieces.push(p);
    }
    homes.push(h);
  }
  return homes;
}
