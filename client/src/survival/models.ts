import { CELL, SIDES, WALL, createRng, flight, groundUnder, isEdge, lanternSpot, levelAt, roofShell, type Home, type ItemId, type Piece, type PieceKind, type ToolId } from '@reincarnate/shared';
import { BufferAttribute, BufferGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, LatheGeometry, SphereGeometry, Vector2, type Matrix4 } from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, paint, post } from '../world/shapes';

const WOOD = '#6b4630';
const DARK = '#3c2a20';
const PALE = '#a07a4e';
const PAPER = '#e2d3ae';
const TILE = '#4b5c58';
const STONE = '#8f8c82';
const CANE = '#8fa04f';
const DRY = '#c6ab62';

const rod = (r0: number, r1: number, h: number, hex: string, sides = 7) => paint(new CylinderGeometry(r1, r0, h, sides), hex);
const ball = (r: number, hex: string, sx = 1, sy = 1, sz = 1, detail = 8) => paint(new SphereGeometry(r, detail, Math.max(4, detail - 2)).scale(sx, sy, sz), hex);
const lathe = (points: readonly (readonly [number, number])[], hex: string, sides = 12) => paint(new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), sides), hex);

/** Three pills in a small dish. */
const pill = (hex: string, gleam: string) => [
  lathe([[0, 0], [0.06, 0], [0.065, 0.012], [0.11, 0.035], [0.125, 0.06], [0.115, 0.06], [0.09, 0.035], [0, 0.022]], '#d8cdb4', 18),
  ...[[-0.035, 0.03, 0.04], [0.042, 0.02, 0.04], [0, -0.035, 0.045]].flatMap(([x, z, r]) => [ball(r!, hex, 1, 1, 1, 12).translate(x!, 0.03 + r!, z!), ball(r! * 0.3, gleam, 1, 1, 0.5, 6).translate(x! - r! * 0.35, 0.03 + r! * 1.55, z! + r! * 0.65)]),
];

/** Things as they lie on the ground, in metres, standing on y = 0. */
const ITEM: Record<ItemId, () => BufferGeometry[]> = {
  wood: () => [
    rod(0.05, 0.035, 0.95, WOOD).rotateZ(1.5).translate(0, 0.05, 0), rod(0.035, 0.022, 0.72, DARK).rotateZ(1.62).rotateY(0.5).translate(0.06, 0.1, 0.06),
    rod(0.022, 0.01, 0.34, WOOD, 5).rotateZ(-0.8).translate(0.3, 0.16, 0),
  ],
  bamboo: () => [0, 1, 2].flatMap((i) => {
    const at = (g: BufferGeometry) => g.rotateZ(Math.PI / 2).rotateY(i * 0.07).translate(0, 0.045 + (i === 2 ? 0.075 : 0), i === 2 ? 0 : i * 0.1 - 0.05);
    return [at(rod(0.045, 0.042, 0.95, CANE, 8)), ...[-0.3, 0, 0.3].map((x) => at(rod(0.05, 0.05, 0.018, '#6f7f38', 8).translate(0, x, 0)))];
  }),
  stone: () => [ball(0.13, STONE, 1.2, 0.72, 0.95, 7).translate(0, 0.07, 0), ball(0.085, '#a19d90', 1, 0.75, 1.2, 6).translate(0.17, 0.05, 0.07), ball(0.06, '#7d7a70', 1.2, 0.8, 1, 6).translate(-0.13, 0.03, 0.13)],
  straw: () => {
    const rng = createRng(5);
    return Array.from({ length: 16 }, () => rod(0.007, 0.002, 0.42 + rng() * 0.25, rng() > 0.4 ? DRY : '#a98f4c', 3).translate(0, 0.24, 0).rotateZ(rng() * 0.9 - 0.45).rotateY(rng() * 6.28));
  },
  // Lingzhi: lacquered fans on short stalks.
  herb: () => [[0, 0.1, 1], [0.09, 0.05, 0.7], [-0.07, 0.15, 0.62]].flatMap(([x, y, s]) => [
    rod(0.016 * s!, 0.02 * s!, y! + 0.03, '#5a2617', 5).translate(x!, (y! + 0.03) / 2, 0),
    lathe([[0.115, 0], [0.1, 0.018], [0.05, 0.034], [0, 0.035]], '#a3391f', 14).scale(s!, s!, s!).rotateX(0.18).translate(x!, y! + 0.02, 0.02),
    lathe([[0, -0.01], [0.12, -0.008], [0.125, 0.004], [0.1, 0.012]], '#e0b56c', 14).scale(s!, s!, s!).rotateX(0.18).translate(x!, y! + 0.02, 0.02),
  ]),
  mushroom: () => [[0, 0, 1], [0.1, 0.05, 0.7], [-0.08, 0.06, 0.55]].flatMap(([x, z, s]) => [
    rod(0.02, 0.016, 0.11, '#e9dcc0', 7).translate(0, 0.055, 0).scale(s!, s!, s!).translate(x!, 0, z!),
    lathe([[0.02, 0.006], [0.085, 0], [0.075, 0.03], [0.04, 0.06], [0, 0.065]], '#a8683a').translate(0, 0.095, 0).scale(s!, s!, s!).translate(x!, 0, z!),
  ]),
  peach: () => [[-0.05, 0], [0.06, 0.04]].flatMap(([x, z]) => [
    ball(0.062, '#e88f7a', 1, 1.05, 1, 10).translate(x!, 0.065, z!), paint(new ConeGeometry(0.03, 0.04, 8), '#d95f62').translate(x!, 0.135, z!),
    ball(0.045, '#5d8a3c', 1, 0.12, 0.4, 6).rotateZ(0.5).translate(x! + 0.03, 0.14, z!),
  ]),
  soup: () => [
    lathe([[0, 0], [0.05, 0], [0.055, 0.02], [0.1, 0.06], [0.125, 0.11], [0.115, 0.11], [0.09, 0.065], [0, 0.05]], '#3f6f75', 18),
    lathe([[0, 0.096], [0.114, 0.095]].reverse() as [number, number][], '#c98f45', 18), ball(0.025, '#a8683a', 1, 0.5, 1).translate(0.03, 0.1, 0.02), ball(0.02, '#5d8a3c', 1, 0.5, 1.4).translate(-0.04, 0.1, -0.01),
  ],
  tonic: () => [
    lathe([[0, 0], [0.055, 0], [0.075, 0.05], [0.06, 0.1], [0.026, 0.13], [0.045, 0.165], [0.04, 0.2], [0.018, 0.225], [0.018, 0.245], [0, 0.245]], '#3f8a72', 16),
    rod(0.02, 0.016, 0.035, '#a3391f', 8).translate(0, 0.257, 0), lathe([[0.028, 0.12], [0.034, 0.13], [0.028, 0.14]], '#c9a253', 12),
  ],
  healing: () => pill('#c8402f', '#f0b09a'),
  qi: () => pill('#3f7fc8', '#a9d8f2'),
};
export const itemModel = (id: ItemId): BufferGeometry => mergeGeometries(ITEM[id]());

/** Tools for the hand: the handle runs up +y from the grip, the edge looks along +z. */
const TOOL: Record<ToolId, () => BufferGeometry[]> = {
  axe: () => [
    rod(0.017, 0.015, 0.74, PALE).translate(0, 0.19, 0), box(0.034, 0.1, 0.09, 0, 0.5, 0.005, '#6f7377'),
    wedge(0.03, 0.09, 0.16, 0.15).translate(0, 0.5, 0.05), rod(0.022, 0.022, 0.04, DRY).translate(0, 0.43, 0),
  ],
  pick: () => [
    rod(0.018, 0.015, 0.78, PALE).translate(0, 0.21, 0), box(0.045, 0.06, 0.08, 0, 0.55, 0, '#6f7377'),
    paint(new ConeGeometry(0.026, 0.27, 5).rotateX(Math.PI / 2 + 0.2).translate(0, 0.525, 0.16), '#8b9095'), paint(new ConeGeometry(0.026, 0.27, 5).rotateX(-Math.PI / 2 - 0.2).translate(0, 0.525, -0.16), '#8b9095'),
    rod(0.022, 0.022, 0.04, DRY).translate(0, 0.49, 0),
  ],
  hammer: () => [rod(0.016, 0.014, 0.42, PALE).translate(0, 0.1, 0), rod(0.045, 0.045, 0.15, '#7c5636', 10).rotateX(Math.PI / 2).translate(0, 0.3, 0), ...[-0.055, 0.055].map((z) => rod(0.048, 0.048, 0.014, '#5d6165', 10).rotateX(Math.PI / 2).translate(0, 0.3, z))],
};
export const toolModel = (id: ToolId): BufferGeometry => mergeGeometries(TOOL[id]());

/** An axe blade: thin at the edge, flaring out. */
function wedge(thick: number, back: number, edge: number, deep: number): BufferGeometry {
  const g = box(1, 1, 1, 0, 0, 0.5, '#a9aeb2');
  const p = g.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const far = p.getZ(i) > 0.5;
    p.setXYZ(i, p.getX(i) * (far ? 0.004 : thick), p.getY(i) * (far ? edge : back), far ? deep : 0);
  }
  g.computeVertexNormals();
  return g;
}

/** What is left of a felled tree, for a trunk of size 1. */
export const stump = (): BufferGeometry => mergeGeometries([
  paint(new CylinderGeometry(0.27, 0.36, 0.5, 9).translate(0, 0.05, 0), '#57412f'), paint(new CylinderGeometry(0.235, 0.255, 0.03, 9).translate(0, 0.31, 0), '#c9a06a'),
  ...[0.4, 2.3, 4.4].map((a) => paint(new ConeGeometry(0.11, 0.5, 5).rotateZ(1.25).translate(-0.34, 0.02, 0), '#4b3828').rotateY(a)),
]);

/** One part of a house in the house's own axes. `bright` collects what glows. */
function part(h: Home, p: Piece, bright: BufferGeometry[]): BufferGeometry[] {
  const [x, z] = [p.i * CELL, p.j * CELL];
  const out: BufferGeometry[] = [];
  /** Built along x around the middle of an edge, then turned into place. */
  const edge = (list: BufferGeometry[]) => list.map((g) => (p.r ? g.translate(x, h.y, z - 1) : g.rotateY(Math.PI / 2).translate(x - 1, h.y, z)));
  const standing = (list: BufferGeometry[], y: number) => list.map((g) => g.rotateY((-p.r * Math.PI) / 2).translate(x, y, z));
  const frame = () => [
    box(0.15, WALL, 0.15, -1, WALL / 2, 0, WOOD), box(0.15, WALL, 0.15, 1, WALL / 2, 0, WOOD), box(2, 0.14, 0.13, 0, WALL - 0.07, 0, WOOD), box(2, 0.1, 0.13, 0, 0.05, 0, WOOD),
  ];
  switch (p.k) {
    case 'floor': {
      const depth = Math.max(0.3, h.y - groundUnder(h, p.i, p.j)[0] + 0.15);
      for (let i = 0; i < 5; i++) out.push(box(0.392, 0.07, 2, x - 0.8 + i * 0.4, h.y - 0.035, z, i % 2 ? '#8a6443' : '#94704c'));
      for (const s of [-0.94, 0.94]) out.push(box(2, 0.15, 0.12, x, h.y - 0.145, z + s, DARK), box(0.12, 0.15, 2, x + s, h.y - 0.145, z, DARK));
      for (const a of [-0.9, 0.9]) for (const b of [-0.9, 0.9]) out.push(post(0.09, depth, x + a, z + b, h.y - depth - 0.06, DARK), box(0.34, 0.16, 0.34, x + a, h.y - depth + 0.02, z + b, STONE));
      break;
    }
    case 'wall':
      out.push(...edge([...frame(), box(1.86, WALL - 0.2, 0.07, 0, WALL / 2, 0, PAPER), box(1.9, 0.08, 0.1, 0, 0.95, 0, WOOD), box(1.84, 0.84, 0.09, 0, 0.52, 0, '#7d5a3c')]));
      break;
    case 'window': {
      const list = [...frame(), box(1.86, 0.86, 0.09, 0, 0.52, 0, '#7d5a3c'), box(1.9, 0.09, 0.14, 0, 0.97, 0, WOOD), box(1.9, 0.09, 0.14, 0, 2.05, 0, WOOD), box(1.86, 0.42, 0.07, 0, 2.28, 0, PAPER)];
      for (let i = -4; i <= 4; i++) list.push(box(0.03, 1.02, 0.035, i * 0.2, 1.5, 0, DARK));
      for (const y of [1.3, 1.72]) list.push(box(1.86, 0.03, 0.035, 0, y, 0, DARK));
      out.push(...edge(list));
      break;
    }
    case 'door': {
      const list = [...frame().slice(0, 3), box(0.1, WALL, 0.12, -0.7, WALL / 2, 0, WOOD), box(0.1, WALL, 0.12, 0.7, WALL / 2, 0, WOOD), box(0.28, WALL, 0.07, -0.86, WALL / 2, 0, PAPER), box(0.28, WALL, 0.07, 0.86, WALL / 2, 0, PAPER),
        box(1.9, 0.12, 0.15, 0, 2.18, 0, WOOD), box(1.4, 0.34, 0.06, 0, 2.36, 0, PAPER)];
      // A short split curtain in the sect's green.
      for (let i = 0; i < 3; i++) list.push(box(0.42, 0.44 + (i === 1 ? 0.03 : 0), 0.015, (i - 1) * 0.45, 1.9, 0.03 + i * 0.004, '#3f6e62'));
      out.push(...edge(list));
      break;
    }
    case 'rail': {
      const list = [post(0.05, 0.98, -1, 0, 0, CANE), post(0.05, 0.98, 1, 0, 0, CANE)];
      for (const y of [0.42, 0.86]) list.push(paint(new CylinderGeometry(0.035, 0.035, 2, 8).rotateZ(Math.PI / 2).translate(0, y, 0), CANE));
      for (let i = -3; i <= 3; i++) list.push(post(0.016, 0.82, i * 0.25, 0, 0.04, '#a3ad62'));
      out.push(...edge(list));
      break;
    }
    case 'stairs': {
      const { drop, run } = flight(h, p);
      const n = Math.max(1, Math.round(drop / 0.19));
      const list: BufferGeometry[] = [];
      for (let i = 0; i < n; i++) {
        const y = -((i + 1) / (n + 1)) * drop;
        list.push(box(run / n + 0.04, drop + y + 0.35, 1.44, 1 + ((i + 0.5) / n) * run, (y - drop - 0.35) / 2, 0, i % 2 ? '#9a968a' : STONE));
      }
      const [a, b] = SIDES[p.r]!;
      out.push(...list.map((g) => g.rotateY(-Math.atan2(b, a)).translate(x, h.y, z)));
      break;
    }
    case 'stove': {
      const y = levelAt(h, p.i, p.j);
      const list = [box(1, 0.1, 1, 0, 0.04, 0, '#7b766a')];
      for (let i = 0; i < 9; i++) list.push(ball(0.14, i % 2 ? STONE : '#7d7a70', 1.1, 0.95, 0.85, 6).translate(0.36, 0.16, 0).rotateY((i / 9) * 6.283));
      for (let i = 0; i < 3; i++) list.push(rod(0.045, 0.04, 0.5, DARK, 6).rotateZ(1.25).translate(0.06, 0.15, 0).rotateY(i * 2.1), rod(0.02, 0.016, 1.25, WOOD, 6).rotateZ(0.42).translate(0.26, 0.58, 0).rotateY(i * 2.1 + 0.5));
      list.push(lathe([[0, 0.36], [0.15, 0.37], [0.22, 0.47], [0.215, 0.58], [0.235, 0.6], [0.2, 0.6], [0.19, 0.5], [0, 0.48]], '#33363a', 16), lathe([[0, 0.56], [0.2, 0.56]].reverse() as [number, number][], '#a8743a', 16), rod(0.006, 0.006, 0.5, '#33363a', 4).translate(0, 0.84, 0));
      out.push(...standing(list, y));
      for (let i = 0; i < 5; i++) bright.push(paint(new ConeGeometry(0.055 + (i % 2) * 0.03, 0.2 + (i % 3) * 0.05, 5).translate(i ? 0.09 : 0, 0.25, 0).rotateY(i * 1.57), '#ffffff').translate(x, y, z));
      break;
    }
    case 'bed':
      out.push(...standing([
        box(1.9, 0.14, 1, 0, 0.07, 0, '#9d8f58'), box(1.94, 0.05, 1.04, 0, 0.03, 0, DARK), paint(new CapsuleGeometry(0.12, 1.55, 4, 10).rotateZ(Math.PI / 2).scale(1, 0.75, 3.6).translate(0.02, 0.2, 0), '#ece4d2'),
        paint(new CapsuleGeometry(0.12, 1, 4, 10).rotateZ(Math.PI / 2).scale(1, 0.85, 3.85).translate(0.26, 0.235, 0), '#3f6e62'), box(0.16, 0.05, 0.94, -0.36, 0.325, 0, '#ece4d2'),
        paint(new CapsuleGeometry(0.085, 0.36, 4, 10).rotateX(Math.PI / 2).translate(-0.7, 0.33, 0), '#b9584a'),
      ], levelAt(h, p.i, p.j)));
      break;
    case 'table': {
      const list = [box(1.1, 0.06, 0.8, 0, 0.37, 0, '#7b5032'), box(1, 0.05, 0.7, 0, 0.32, 0, WOOD)];
      for (const a of [-0.44, 0.44]) for (const b of [-0.3, 0.3]) list.push(box(0.07, 0.32, 0.07, a, 0.16, b, WOOD));
      list.push(lathe([[0, 0], [0.05, 0], [0.08, 0.05], [0.06, 0.1], [0.02, 0.115], [0, 0.13]], '#3f6f75', 14).translate(0.1, 0.4, 0));
      for (const [a, b] of [[-0.2, 0.15], [-0.25, -0.14]]) list.push(lathe([[0, 0], [0.025, 0], [0.04, 0.05], [0.034, 0.05], [0, 0.015]], '#e6dfcd', 12).translate(a!, 0.4, b!));
      for (const s of [-1, 1]) list.push(box(0.46, 0.07, 0.46, 0, 0.035, s * 0.68, '#8f3f34'));
      out.push(...standing(list, levelAt(h, p.i, p.j)));
      break;
    }
    case 'lantern': {
      const y = levelAt(h, p.i, p.j);
      const [lx, lz] = lanternSpot(p);
      const list = [box(0.3, 0.05, 0.3, 0, 0.025, 0, DARK), box(0.3, 0.05, 0.3, 0, 0.98, 0, DARK), box(0.25, 0.03, 0.25, 0, 0.36, 0, DARK)];
      for (const a of [-0.125, 0.125]) for (const b of [-0.125, 0.125]) list.push(box(0.03, 0.96, 0.03, a, 0.5, b, DARK));
      out.push(...list.map((g) => g.translate(lx, y, lz)));
      bright.push(box(0.22, 0.58, 0.22, lx, y + 0.67, lz, '#ffffff'));
      break;
    }
    case 'roof': break;
  }
  return out;
}

/** Whole roof with thickness: tiles above, boards below, a fascia along the eaves. */
function roofing(h: Home): BufferGeometry[] {
  const shell = roofShell(h);
  if (!shell) return [];
  const { positions: p, indices: t } = shell;
  const make = (pos: Float32Array, idx: ArrayLike<number>, hex: string, tiles: boolean) => {
    const g = new BufferGeometry().setAttribute('position', new BufferAttribute(pos, 3));
    g.setIndex([...idx as Uint32Array]);
    const c = toCreasedNormals(g, 0.33);
    const normals = c.getAttribute('normal');
    return paint(c, hex, tiles).setAttribute('normal', normals);
  };
  const low = p.map((v, i) => (i % 3 === 1 ? v - 0.13 : v));
  const back = t.slice();
  for (let i = 0; i < back.length; i += 3) [back[i + 1], back[i + 2]] = [back[i + 2]!, back[i + 1]!];
  const open = new Map<string, [number, number]>();
  for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) {
    const [a, b] = [t[i + k]!, t[i + ((k + 1) % 3)]!];
    if (!open.delete(`${b},${a}`)) open.set(`${a},${b}`, [a, b]);
  }
  const rim: number[] = [];
  for (const [a, b] of open.values()) {
    const at = (i: number, dy: number) => [p[i * 3]!, p[i * 3 + 1]! + dy, p[i * 3 + 2]!];
    const [u, v, w, x] = [at(a, 0.035), at(b, 0.035), at(a, -0.15), at(b, -0.15)];
    rim.push(...u, ...w, ...v, ...v, ...w, ...x);
  }
  const edge = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(rim), 3));
  edge.computeVertexNormals();
  return [make(p, t, TILE, true), make(low, back, '#5a3d2a', false), paint(edge, WOOD)];
}

export interface Shape { solid: BufferGeometry; bright: BufferGeometry | null }
/** Geometry of a house in its own axes, or of the one piece somebody is about to place. */
export function homeModel(h: Home, only?: Piece): Shape | null {
  const bright: BufferGeometry[] = [];
  const parts: BufferGeometry[] = [];
  const posts = new Set<string>();
  for (const p of only ? [only] : h.pieces) {
    const list = part(h, p, bright);
    // Walls that meet share a post.
    if (isEdge(p.k) && p.k !== 'rail') {
      const ends = p.r ? [`${p.i},${p.j}`, `${p.i + 1},${p.j}`] : [`${p.i},${p.j + 1}`, `${p.i},${p.j}`];
      ends.forEach((e, i) => {
        if (posts.has(e)) list[i] = undefined as never;
        posts.add(e);
      });
    }
    parts.push(...list.filter(Boolean));
  }
  const roofed = only ? (only.k === 'roof' ? { ...h, pieces: [only] } : null) : h;
  if (roofed) parts.push(...roofing(roofed));
  if (!parts.length) return null;
  return { solid: mergeGeometries(parts.map(plainAttributes)), bright: bright.length ? mergeGeometries(bright.map(plainAttributes)) : null };
}
function plainAttributes(g: BufferGeometry): BufferGeometry {
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'aRoof'].includes(name)) g.deleteAttribute(name);
  return g;
}

/** A piece for its picture in the list. */
export const pieceModel = (k: PieceKind): BufferGeometry => {
  const h: Home = { x: 0, z: 0, yaw: 0, y: 0, pieces: [] };
  const s = k === 'stairs' ? null : homeModel(h, { k, i: 0, j: 0, r: isEdge(k) ? 1 : 0 });
  if (s) return s.bright ? mergeGeometries([s.solid, s.bright]) : s.solid;
  return mergeGeometries([0, 1, 2].map((i) => box(0.4, 0.2 + i * 0.2, 1.4, 0.4 - i * 0.4, 0.1 + i * 0.1, 0, i % 2 ? '#9a968a' : STONE)));
};

/** Many copies of small things as one drawing. */
export function stamp(list: readonly { geo: BufferGeometry; at: Matrix4 }[]): BufferGeometry | null {
  return list.length ? mergeGeometries(list.map(({ geo, at }) => geo.clone().applyMatrix4(at))) : null;
}
