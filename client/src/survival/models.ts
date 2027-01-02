import { CELL, ROOM_Y, SIDES, WALL, createRng, flight, groundUnder, isEdge, lanternSpot, levelAt, pillars, roofShell, type Home, type ItemId, type Piece, type PieceKind, type Room, type ToolId, type GearId } from '@reincarnate/shared';
import { BufferAttribute, BufferGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, LatheGeometry, SphereGeometry, TorusGeometry, Vector2, type Matrix4 } from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, paint, post } from '../world/shapes';
import TOOLS from './tools.json';

const WOOD = '#6b4630';
const DARK = '#3c2a20';
const PAPER = '#e2d3ae';
const TILE = '#4b5c58';
const STONE = '#8f8c82';
const CANE = '#8fa04f';
const DRY = '#c6ab62';
const CLAY = '#a9745a';
const BRICK = '#9c5f49';
const IRON = '#4c5258';
const STEEL = '#8d979c';
const BRONZE = '#b08a4a';
const JADE = '#7cc4ae';
const PORCELAIN = '#e6dfcd';
const RED = '#8f3f34';
const FLAME = '#ffc07c';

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
  clay: () => [ball(0.13, CLAY, 1.25, 0.7, 1, 9).translate(0, 0.06, 0), ball(0.09, '#b9836a', 1.1, 0.8, 1.2, 8).translate(0.15, 0.05, 0.07), ball(0.07, '#986650', 1.2, 0.75, 1, 8).translate(-0.12, 0.04, 0.12)],
  ore: () => [ball(0.14, '#5f5a57', 1.15, 0.85, 1, 6).translate(0, 0.09, 0), ball(0.08, '#6b6460', 1, 0.8, 1.2, 5).translate(0.17, 0.05, 0.05),
    ...[[0.05, 0.15, 0.09], [-0.07, 0.12, 0.1], [0.1, 0.09, 0.11], [0.18, 0.08, 0.13], [-0.02, 0.08, 0.135]].map(([x, y, z]) => ball(0.03, '#b5673a', 1.2, 0.8, 1, 5).translate(x!, y!, z!))],
  plank: () => [0, 1, 2].map((i) => box(0.9, 0.035, 0.16, (i - 1) * 0.02, 0.02 + (i === 2 ? 0.037 : 0), i === 2 ? 0 : i * 0.18 - 0.09, i % 2 ? '#9a734c' : '#a98258').rotateY(i * 0.05)),
  brick: () => [[0, 0], [1, 0], [0.5, 1]].map(([i, j]) => box(0.24, 0.09, 0.12, i! * 0.26 - 0.13, 0.045 + j! * 0.092, 0, j ? '#a96a52' : BRICK)),
  coal: () => [[0, 0.06, 0], [0.12, 0.05, 0.05], [-0.1, 0.05, 0.07], [0.02, 0.05, 0.13], [0.04, 0.14, 0.05]].map(([x, y, z], i) => rod(0.045, 0.04, 0.13, i % 2 ? '#2b2826' : '#35302d', 6).rotateZ(1.2 + i).rotateY(i * 1.3).translate(x!, y!, z!)),
  iron: () => [[0, 0], [1, 0], [0.5, 1]].map(([i, j]) => paint(new CylinderGeometry(0.075, 0.1, 0.07, 4).rotateY(Math.PI / 4).scale(2, 1, 0.9).translate(i! * 0.17 - 0.085, 0.035 + j! * 0.07, 0).rotateY(Math.PI / 2), j ? STEEL : '#7d878c')),
  glass: () => [0, 1].map((i) => box(0.34, 0.34, 0.015, 0, 0.17, 0, i ? '#b9dcd4' : '#a5cfc8').rotateX(-0.25).translate(i * 0.1 - 0.05, 0, i * 0.07)),
  gear: () => [
    rod(0.13, 0.13, 0.05, BRONZE, 16).translate(0, 0.03, 0), rod(0.045, 0.045, 0.07, IRON, 10).translate(0, 0.035, 0),
    ...Array.from({ length: 10 }, (_, i) => box(0.05, 0.05, 0.05, 0.145, 0.03, 0, BRONZE).rotateY((i / 10) * 6.283)),
  ],
  bun: () => [
    lathe([[0, 0], [0.16, 0], [0.17, 0.06], [0.155, 0.06], [0.15, 0.02], [0, 0.02]], '#b08d52', 18),
    ...[0, 1, 2].map((i) => lathe([[0.07, 0], [0.075, 0.03], [0.05, 0.065], [0.014, 0.085], [0, 0.08]], '#f0e6d2', 12).translate(Math.sin(i * 2.09) * 0.075, 0.03, Math.cos(i * 2.09) * 0.075)),
  ],
  feast: () => [
    lathe([[0, 0], [0.1, 0], [0.19, 0.045], [0.18, 0.05], [0.09, 0.018], [0, 0.018]], PORCELAIN, 20), ball(0.09, '#b8743c', 1.3, 0.6, 0.85, 10).translate(0, 0.065, 0),
    ...[0, 1, 2, 3, 4].map((i) => ball(0.026, ['#a3391f', '#6f9a4a', '#e0b56c', '#6f9a4a', '#a8683a'][i]!, 1.2, 0.7, 1, 6).translate(Math.sin(i * 1.26) * 0.13, 0.05, Math.cos(i * 1.26) * 0.12)),
  ],
  obsidian: () => [[0, 0.1, 0, 1, 0.2], [0.13, 0.06, 0.06, 0.7, 1.1], [-0.12, 0.055, 0.07, 0.62, -0.9], [0.03, 0.04, 0.15, 0.5, 2.4]].map(([x, y, z, s, a], i) =>
    paint(new CylinderGeometry(0.015, 0.1, 0.34, 5).scale(1, 1, 0.6).rotateZ(a! * 0.5).rotateY(a!).scale(s!, s!, s!).translate(x!, y!, z!), i % 2 ? '#6d6184' : '#463c58')),
  everice: () => [[0, 0.17, 0, 1, 0.1], [0.14, 0.1, 0.05, 0.62, -0.4], [-0.12, 0.09, 0.07, 0.55, 0.5]].map(([x, y, z, s, a], i) =>
    paint(new CylinderGeometry(0.055, 0.085, 0.38, 4).rotateY(0.6).rotateZ(a!).scale(s!, s!, s!).translate(x!, y!, z!), i ? '#a9dcec' : '#7cc0dc')),
  bone: () => [[0.1, 0.05, 0], [-0.5, 0.11, 0.03]].flatMap(([a, y, z]) => [rod(0.026, 0.024, 0.5, '#cfc4a4', 7), ...[-1, 1].flatMap((e) => [-1, 1].map((s) => ball(0.04, '#d9cfb2').translate(s * 0.028, e * 0.26, 0)))].map((g) => g.rotateZ(Math.PI / 2).rotateY(a!).translate(0, y!, z!))),
  orb: () => [ball(0.13, '#62cdb8', 1, 1, 1, 16).translate(0, 0.17, 0), ball(0.045, '#eafff8', 1, 0.7, 0.6, 8).translate(-0.045, 0.23, 0.085), paint(new TorusGeometry(0.15, 0.011, 6, 24).rotateX(1.2).rotateZ(0.35).translate(0, 0.17, 0), '#c9a253'), paint(new TorusGeometry(0.15, 0.011, 6, 24).rotateX(1.5).rotateZ(-0.7).translate(0, 0.17, 0), '#c9a253')],
};

/** Forged things for the bag, standing up: blade colour, its light edge, and what holds it. */
const METAL: Record<'iron' | 'obsidian' | 'ice', readonly [string, string, string]> = { iron: ['#7f8a90', '#b9c3c6', '#8a6a3c'], obsidian: ['#4c4260', '#9a88b8', '#9a7a42'], ice: ['#6fb7d6', '#d4f2fb', '#b9a25c'] };
export function gearModel(id: GearId): BufferGeometry {
  const [main, edge, trim] = METAL[id.startsWith('iron') ? 'iron' : id.startsWith('obsidian') ? 'obsidian' : 'ice'];
  if (id.endsWith('blade')) return mergeGeometries([
    paint(new CylinderGeometry(0.035, 0.05, 0.78, 4).scale(1, 1, 0.28).translate(0, 0.63, 0), main), paint(new ConeGeometry(0.035, 0.12, 4).scale(1, 1, 0.28).translate(0, 1.08, 0), edge),
    paint(new CylinderGeometry(0.008, 0.012, 0.76, 4).translate(0, 0.63, 0.006), edge), box(0.2, 0.035, 0.05, 0, 0.225, 0, trim), ball(0.03, JADE).translate(0, 0.225, 0.03),
    rod(0.019, 0.019, 0.19, '#4a2f27', 8).translate(0, 0.12, 0), ball(0.03, trim).translate(0, 0.015, 0),
  ].map((g) => g.rotateZ(-0.6)));
  const list = [lathe([[0.15, 0], [0.165, 0.12], [0.2, 0.3], [0.19, 0.42], [0.1, 0.48]], main, 20).scale(1, 1, 0.62), lathe([[0.17, 0.1], [0.178, 0.115], [0.172, 0.13]], trim, 20).scale(1, 1, 0.64), lathe([[0.1, 0.46], [0.118, 0.49], [0.1, 0.5]], trim, 20).scale(1, 1, 0.66)];
  for (const s of [-1, 1]) {
    list.push(...[0, 1, 2].map((i) => ball(0.1 - i * 0.008, i % 2 ? edge : main, 1.05, 0.45, 1, 12).rotateZ(s * -0.55).translate(s * (0.2 + i * 0.03), 0.43 - i * 0.05, 0)));
    list.push(...[0, 1].map((i) => box(0.12, 0.15, 0.02, s * 0.075, -0.07 - i * 0.0, 0.1, i ? edge : main).rotateX(0.12)));
  }
  list.push(ball(0.045, JADE, 1, 1, 0.5, 12).translate(0, 0.3, 0.122), paint(new TorusGeometry(0.055, 0.01, 6, 18).translate(0, 0.3, 0.118), trim));
  return mergeGeometries(list);
}
export const itemModel = (id: ItemId): BufferGeometry => mergeGeometries(ITEM[id]());

const bytes = (text: string): ArrayBuffer => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;
/** Tools for the hand, made by tools/build-tools.ts: the handle runs up +y from the grip, the edge looks along +z. */
export function toolModel(id: ToolId): BufferGeometry {
  const t = TOOLS[id === 'steelaxe' ? 'axe' : id === 'steelpick' ? 'pick' : id];
  const color = Float32Array.from(new Uint8Array(bytes(t.c)), (v) => ((v / 255 + 0.055) / 1.055) ** 2.4);
  // Steel: whatever is grey rather than brown shines blue and bright.
  if (id.startsWith('steel')) for (let i = 0; i < color.length; i += 3) {
    const [r, b] = [color[i]!, color[i + 2]!];
    if (b > r * 0.72) [color[i], color[i + 1], color[i + 2]] = [Math.min(0.5, r * 1.9 + 0.07), Math.min(0.62, r * 2.1 + 0.12), Math.min(0.68, r * 2.2 + 0.16)];
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(Float32Array.from(new Int16Array(bytes(t.p)), (v) => v * t.size), 3));
  g.setAttribute('normal', new BufferAttribute(new Int8Array(bytes(t.n)), 3, true));
  g.setAttribute('color', new BufferAttribute(color, 3));
  return g.setAttribute('aRoof', new BufferAttribute(new Float32Array(color.length / 3), 1));
}

/** What is left of a felled tree, for a trunk of size 1. */
export const stump = (): BufferGeometry => mergeGeometries([
  paint(new CylinderGeometry(0.27, 0.36, 0.5, 9).translate(0, 0.05, 0), '#57412f'), paint(new CylinderGeometry(0.235, 0.255, 0.03, 9).translate(0, 0.31, 0), '#c9a06a'),
  ...[0.4, 2.3, 4.4].map((a) => paint(new ConeGeometry(0.11, 0.5, 5).rotateZ(1.25).translate(-0.34, 0.02, 0), '#4b3828').rotateY(a)),
]);

const stool = () => lathe([[0, 0], [0.145, 0], [0.155, 0.03], [0.19, 0.14], [0.2, 0.22], [0.19, 0.3], [0.155, 0.41], [0.13, 0.44], [0, 0.445]], '#7c9086', 10);

/** Yoke-back armchair with a cushion; looks along +z, as all furniture does. */
function chair(): BufferGeometry[] {
  const list = [box(0.54, 0.05, 0.5, 0, 0.41, 0, '#7b5032'), box(0.46, 0.05, 0.42, 0, 0.45, 0.01, '#3f6e62'), box(0.5, 0.04, 0.05, 0, 0.14, 0.2, WOOD)];
  for (const s of [-1, 1]) {
    list.push(post(0.022, 1.05, s * 0.24, -0.22, 0, WOOD), post(0.022, 0.66, s * 0.24, 0.2, 0, WOOD), box(0.045, 0.035, 0.5, s * 0.24, 0.67, 0, WOOD), box(0.04, 0.04, 0.42, s * 0.24, 0.16, 0, WOOD));
    list.push(box(0.12, 0.05, 0.05, s * 0.3, 1.04, -0.22, WOOD).rotateZ(s * 0.06));
  }
  list.push(box(0.56, 0.06, 0.05, 0, 1.06, -0.22, WOOD), box(0.17, 0.6, 0.025, 0, 0.75, -0.225, '#8a5c3a'), paint(new CylinderGeometry(0.05, 0.05, 0.03, 12).rotateX(Math.PI / 2).translate(0, 0.86, -0.208), BRONZE));
  return list;
}

/** A broad seat of lacquer and gold, with a screen behind it. */
function throne(): BufferGeometry[] {
  const list = [box(1.5, 0.05, 1.1, 0, 0.025, -0.1, '#5d2a26'), box(1.1, 0.3, 0.66, 0, 0.2, -0.05, RED), box(1.16, 0.06, 0.72, 0, 0.38, -0.05, BRONZE), box(1, 0.06, 0.6, 0, 0.43, -0.03, '#c9a253'),
    box(1.2, 0.95, 0.07, 0, 0.85, -0.4, RED), box(0.9, 0.62, 0.03, 0, 0.88, -0.355, '#c9a253'), box(0.8, 0.52, 0.03, 0, 0.88, -0.345, '#7a3430'), box(1.4, 0.09, 0.12, 0, 1.36, -0.4, BRONZE)];
  for (const s of [-1, 1]) {
    list.push(box(0.1, 0.26, 0.56, s * 0.53, 0.55, -0.06, RED), box(0.13, 0.06, 0.62, s * 0.53, 0.7, -0.05, BRONZE), ball(0.06, '#c9a253', 1, 1, 1, 10).translate(s * 0.53, 0.72, 0.25));
    list.push(post(0.05, 1.5, s * 0.64, -0.4, 0, BRONZE), ball(0.075, JADE, 1, 1.2, 1, 10).translate(s * 0.64, 1.56, -0.4), ball(0.11, '#c9a253', 1.5, 0.6, 0.5, 8).rotateZ(s * 0.5).translate(s * 0.3, 1.45, -0.4));
  }
  list.push(ball(0.12, JADE, 1, 1, 0.5, 12).translate(0, 1.47, -0.38), paint(new CylinderGeometry(0.16, 0.16, 0.03, 20).rotateX(Math.PI / 2).translate(0, 0.9, -0.33), '#c9a253'));
  return list;
}

/** Books, scrolls and jars against the wall. */
function shelf(seed: number): BufferGeometry[] {
  const rng = createRng(seed + 3);
  const z = -0.72;
  const list = [box(1.6, 1.8, 0.03, 0, 0.9, z - 0.17, '#5d3f2b')];
  for (const s of [-1, 1]) list.push(box(0.05, 1.8, 0.36, s * 0.78, 0.9, z, WOOD));
  for (const y of [0.06, 0.5, 0.94, 1.38, 1.8]) list.push(box(1.62, 0.04, 0.38, 0, y, z, WOOD));
  const covers = ['#3f6e62', RED, '#3c5a70', '#b08d52', '#6b4a63'];
  for (const y of [0.08, 0.52, 0.96, 1.4]) for (let x = -0.7; x < 0.66;) {
    const roll = rng();
    if (roll < 0.62) {
      const w = 0.05 + rng() * 0.05;
      const tall = 0.24 + rng() * 0.09;
      list.push(box(w, tall, 0.22, x + w / 2, y + tall / 2, z + 0.02, covers[Math.floor(rng() * 5)]!));
      x += w + 0.008;
    } else if (roll < 0.8) {
      for (const [a, b] of [[0.04, 0.04], [0.12, 0.04], [0.08, 0.11]]) list.push(rod(0.037, 0.037, 0.26, '#e2d3ae', 7).rotateX(Math.PI / 2).translate(x + a!, y + b!, z));
      x += 0.2;
    } else {
      list.push(lathe([[0, 0], [0.05, 0], [0.085, 0.09], [0.07, 0.16], [0.035, 0.19], [0.045, 0.22], [0, 0.22]], rng() > 0.5 ? '#3f6f75' : PORCELAIN, 10).translate(x + 0.1, y, z));
      x += 0.22;
    }
  }
  return list;
}

/** Bench with a vice, a saw, a plane and shavings. */
function workbench(): BufferGeometry[] {
  const z = -0.3;
  const list = [box(1.7, 0.09, 0.76, 0, 0.8, z, '#9a734c'), box(1.5, 0.05, 0.6, 0, 0.24, z, WOOD), box(1.5, 0.1, 0.05, 0, 0.7, z + 0.3, WOOD)];
  for (const a of [-0.74, 0.74]) for (const b of [-0.3, 0.3]) list.push(box(0.1, 0.78, 0.1, a, 0.39, z + b, WOOD));
  list.push(box(0.12, 0.16, 0.2, 0.62, 0.88, z + 0.28, IRON), rod(0.012, 0.012, 0.26, STEEL, 6).rotateZ(Math.PI / 2).translate(0.62, 0.86, z + 0.44), rod(0.02, 0.02, 0.18, STEEL, 8).rotateX(Math.PI / 2).translate(0.62, 0.86, z + 0.36));
  list.push(box(0.5, 0.006, 0.11, -0.35, 0.853, z + 0.1, STEEL).rotateY(0.15), box(0.14, 0.03, 0.12, -0.66, 0.86, z + 0.18, '#7b5032'));
  list.push(box(0.26, 0.07, 0.08, 0.1, 0.885, z - 0.05, '#7b5032'), box(0.03, 0.09, 0.06, 0.12, 0.95, z - 0.05, STEEL).rotateZ(0), box(0.7, 0.05, 0.16, 0.05, 0.87, z - 0.22, '#b08a5c'));
  for (let i = 0; i < 4; i++) list.push(box(0.6 - i * 0.07, 0.05, 0.14, -0.3 + (i % 2) * 0.1, 0.3 + i * 0.05, z + (i % 2) * 0.1 - 0.05, i % 2 ? '#a98258' : '#8d6a45'));
  return list;
}

/** Forged iron on an oak block, with the hammer laid across. */
const anvil = (): BufferGeometry[] => [
  rod(0.3, 0.27, 0.46, '#5d4532', 12).translate(0, 0.23, 0), rod(0.305, 0.305, 0.04, IRON, 12).translate(0, 0.36, 0), box(0.34, 0.06, 0.26, 0, 0.49, 0, IRON), box(0.18, 0.12, 0.15, 0, 0.57, 0, IRON),
  box(0.46, 0.13, 0.2, 0, 0.69, 0, '#5b6268'), box(0.44, 0.012, 0.18, 0, 0.76, 0, STEEL), paint(new ConeGeometry(0.085, 0.3, 10).rotateZ(-Math.PI / 2).scale(1, 0.75, 1).translate(0.37, 0.7, 0), '#5b6268'), box(0.1, 0.06, 0.16, -0.27, 0.72, 0, '#5b6268'),
  rod(0.016, 0.016, 0.36, WOOD, 6).rotateZ(Math.PI / 2).rotateY(0.5).translate(-0.02, 0.79, 0.02), box(0.07, 0.07, 0.13, 0.13, 0.8, -0.06, IRON).rotateY(0),
];

/** A flame for a fire box. */
const flames = (n: number, size: number): BufferGeometry[] =>
  Array.from({ length: n }, (_, i) => paint(new ConeGeometry(0.05 * size, (0.16 + (i % 3) * 0.05) * size, 5).translate((i - (n - 1) / 2) * 0.085 * size, 0.1 * size, (i % 2) * 0.03), FLAME));

/** Domed brick kiln with an arched mouth and a short chimney. */
function kiln(glow: BufferGeometry[]): BufferGeometry[] {
  const list: BufferGeometry[] = [rod(0.74, 0.72, 0.14, STONE, 14).translate(0, 0.07, 0)];
  const rows = 9;
  for (let j = 0; j < rows; j++) {
    const up = j / rows;
    const r = 0.66 * Math.sqrt(1 - Math.max(0, (up - 0.32) / 0.72) ** 2);
    const n = Math.max(6, Math.round(r * 17));
    for (let i = 0; i < n; i++) {
      const a = ((i + (j % 2) / 2) / n) * 6.283;
      // The mouth stays open.
      if (j < 4 && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.42) continue;
      list.push(box((6.283 * r) / n - 0.012, 0.135, 0.17, 0, 0.21 + j * 0.143, r - 0.05, (i * 7 + j * 3) % 5 === 0 ? '#8a513e' : (i + j) % 3 ? BRICK : '#ab7058').rotateY(a));
    }
  }
  list.push(rod(0.6, 0.6, 0.62, '#2a2320', 9).translate(0, 0.45, -0.06), ball(0.58, '#4b352b', 1, 1.05, 1, 9).translate(0, 0.84, 0), rod(0.17, 0.14, 0.42, '#8a513e', 10).translate(0, 1.58, 0), rod(0.18, 0.18, 0.05, STONE, 10).translate(0, 1.78, 0));
  for (let i = -3; i <= 3; i++) list.push(box(0.1, 0.16, 0.2, 0, 0.32, 0.62, '#7d4937').rotateZ(0).translate(0, 0, 0).translate(Math.sin(i * 0.5) * 0.3, 0.3 * Math.cos(i * 0.5) + 0.12, 0));
  list.push(box(0.62, 0.05, 0.3, 0, 0.16, 0.72, STONE));
  for (let i = 0; i < 3; i++) list.push(rod(0.035, 0.03, 0.4, DARK, 6).rotateZ(1.4 + i * 0.15).translate(0, 0.22 + i * 0.03, 0.58 + i * 0.03));
  glow.push(...flames(4, 1.5).map((g) => g.translate(0, 0.2, 0.57)));
  return list;
}

/** Clay stove with two hobs: a wok on one, a steamer on the other, and the fire below. */
function range(glow: BufferGeometry[]): BufferGeometry[] {
  const z = -0.45;
  const list = [box(1.4, 0.1, 0.84, 0, 0.05, z, STONE), box(1.34, 0.64, 0.78, 0, 0.42, z, '#c8b596'), box(1.42, 0.07, 0.86, 0, 0.77, z, BRICK), box(1.34, 0.5, 0.1, 0, 1.04, z - 0.36, '#c8b596'), box(1.42, 0.05, 0.14, 0, 1.31, z - 0.36, BRICK)];
  for (const s of [-1, 1]) {
    list.push(box(0.36, 0.34, 0.02, s * 0.34, 0.34, z + 0.39, '#241c18'), box(0.44, 0.06, 0.05, s * 0.34, 0.54, z + 0.4, BRICK), box(0.05, 0.38, 0.05, s * 0.34 - 0.2, 0.32, z + 0.4, BRICK), box(0.05, 0.38, 0.05, s * 0.34 + 0.2, 0.32, z + 0.4, BRICK), rod(0.25, 0.25, 0.03, IRON, 16).translate(s * 0.34, 0.815, z));
    glow.push(...flames(3, 1).map((g) => g.translate(s * 0.34, 0.2, z + 0.41)));
  }
  list.push(lathe([[0, 0.83], [0.1, 0.835], [0.23, 0.91], [0.29, 0.98], [0.275, 0.98], [0.2, 0.92], [0, 0.87]], '#33363a', 18).translate(-0.34, 0, z), rod(0.016, 0.016, 0.24, WOOD, 6).rotateX(1.25).translate(-0.34, 1, z + 0.38), ...[[0, 0], [0.08, 0.05], [-0.07, 0.06], [0.02, -0.09]].map(([a, b], i) => ball(0.045, i % 2 ? '#6f9a4a' : '#b8743c', 1.2, 0.6, 1, 6).translate(-0.34 + a!, 0.9, z + b!)));
  for (let i = 0; i < 2; i++) list.push(lathe([[0, 0.83], [0.21, 0.83], [0.215, 0.95], [0, 0.95]], '#b99a5e', 16).translate(0.34, i * 0.125, z), lathe([[0.212, 0.845], [0.222, 0.855], [0.212, 0.865]], '#8d7040', 16).translate(0.34, i * 0.125, z));
  list.push(lathe([[0.215, 1.08], [0.12, 1.14], [0.03, 1.155], [0.03, 1.19], [0, 1.19]], '#c9ab6b', 16).translate(0.34, 0, z));
  return list;
}

/** Counter with a board, a basin, jars and a rack of ladles; its own little hearth at one end. */
function kitchen(glow: BufferGeometry[]): BufferGeometry[] {
  const z = -0.56;
  const list = [box(1.9, 0.72, 0.64, 0, 0.4, z, '#7d5a3c'), box(1.96, 0.07, 0.74, 0, 0.84, z, '#b7ab97'), box(1.9, 0.08, 0.6, 0, 0.04, z, DARK)];
  for (const a of [-0.63, 0, 0.63]) list.push(box(0.56, 0.52, 0.02, a, 0.42, z + 0.33, '#94704c'), box(0.1, 0.02, 0.03, a + 0.15, 0.6, z + 0.35, BRONZE));
  // Board with a cleaver and greens; basin; a pot over the small hearth.
  list.push(box(0.5, 0.035, 0.32, -0.05, 0.895, z + 0.08, '#c29a66'), box(0.2, 0.08, 0.008, 0.06, 0.95, z + 0.08, STEEL).rotateY(0), ...[0, 1, 2, 3].map((i) => ball(0.028, i % 2 ? '#6f9a4a' : '#d06a3e', 1.6, 0.8, 1, 6).translate(-0.24 + i * 0.05, 0.925, z + 0.02 + (i % 2) * 0.09)));
  list.push(lathe([[0, 0.88], [0.1, 0.88], [0.2, 0.96], [0.185, 0.965], [0.1, 0.9], [0, 0.9]], '#3f6f75', 18).translate(-0.66, 0, z + 0.04), lathe([[0, 0.94], [0.16, 0.94]].reverse() as [number, number][], '#9cc4c0', 18).translate(-0.66, 0, z + 0.04));
  list.push(box(0.46, 0.2, 0.46, 0.66, 0.97, z, BRICK), box(0.22, 0.12, 0.02, 0.66, 0.96, z + 0.235, '#241c18'), lathe([[0, 1.07], [0.14, 1.08], [0.19, 1.16], [0.18, 1.26], [0.12, 1.3], [0.03, 1.32], [0.03, 1.35], [0, 1.35]], '#33363a', 16).translate(0.66, 0, z));
  glow.push(...flames(2, 0.7).map((g) => g.translate(0.66, 0.9, z + 0.24)));
  list.push(box(1.9, 0.05, 0.05, 0, 1.75, z - 0.26, WOOD), box(1.8, 0.035, 0.24, 0, 1.46, z - 0.2, WOOD));
  for (const s of [-0.92, 0.92]) list.push(box(0.05, 0.92, 0.05, s, 1.32, z - 0.28, WOOD));
  for (let i = 0; i < 5; i++) {
    list.push(rod(0.008, 0.008, 0.2, WOOD, 4).translate(-0.7 + i * 0.16, 1.63, z - 0.22), ball(0.035, i % 2 ? STEEL : BRONZE, 1, 0.7, 1, 6).translate(-0.7 + i * 0.16, 1.53, z - 0.22));
    if (i < 4) list.push(lathe([[0, 0], [0.05, 0], [0.07, 0.07], [0.045, 0.13], [0.05, 0.15], [0, 0.155]], ['#3f6f75', PORCELAIN, '#8a513e', JADE][i]!, 10).translate(0.15 + i * 0.19, 1.48, z - 0.2));
  }
  return list;
}

/** Radius of the flywheel, and where its axle lies. */
export const WHEEL = { r: 0.46, y: 0.62, z: 0.44 } as const;
/** Bronze flywheel with eight spokes, turning about z. */
export const flywheel = (): BufferGeometry => mergeGeometries([
  paint(new TorusGeometry(WHEEL.r, 0.045, 6, 24), BRONZE), rod(0.08, 0.08, 0.12, IRON, 12).rotateX(Math.PI / 2),
  ...[0, 1, 2, 3].map((i) => box(WHEEL.r * 2, 0.04, 0.03, 0, 0, 0, '#96733b').rotateZ((i * Math.PI) / 4)),
].map(plainAttributes));
/** A charcoal burner, a flywheel, and a jade crystal held in coils of copper. */
function generator(glow: BufferGeometry[], lit: boolean): BufferGeometry[] {
  const list = [box(1.2, 0.12, 1.1, 0, 0.06, 0, STONE), box(0.9, 0.5, 0.6, 0, 0.4, -0.12, '#6b4630'), box(0.96, 0.06, 0.66, 0, 0.67, -0.12, IRON), box(0.96, 0.06, 0.66, 0, 0.16, -0.12, IRON)];
  for (const a of [-0.44, 0.44]) for (const b of [-0.4, 0.16]) list.push(box(0.06, 0.56, 0.06, a, 0.42, b, IRON));
  for (const s of [-1, 1]) list.push(box(0.08, 0.66, 0.08, s * 0.1, 0.34, 0.33, IRON));
  list.push(rod(0.03, 0.03, 0.4, STEEL, 8).rotateX(Math.PI / 2).translate(0, WHEEL.y, 0.32));
  list.push(lathe([[0, 0.7], [0.24, 0.7], [0.26, 0.76], [0.15, 0.82], [0.13, 0.86], [0, 0.86]], BRONZE, 16).translate(0, 0, -0.12), lathe([[0.14, 1.34], [0.16, 1.38], [0.06, 1.46], [0, 1.5]].reverse() as [number, number][], BRONZE, 16).translate(0, 0, -0.12), lathe([[0, 1.33], [0.14, 1.34]].reverse() as [number, number][], BRONZE, 16).translate(0, 0, -0.12));
  for (let i = 0; i < 3; i++) list.push(rod(0.014, 0.014, 0.5, BRONZE, 5).translate(0.15, 1.1, 0).rotateY(i * 2.094).translate(0, 0, -0.12));
  for (let i = 0; i < 4; i++) list.push(paint(new TorusGeometry(0.145, 0.012, 5, 16).rotateX(Math.PI / 2).translate(0, 0.94 + i * 0.1, -0.12), '#b5673a'));
  list.push(rod(0.07, 0.06, 0.7, IRON, 8).translate(0.38, 1, -0.34), rod(0.085, 0.085, 0.05, BRONZE, 8).translate(0.38, 1.34, -0.34), box(0.03, 0.2, 0.24, 0.465, 0.4, -0.12, '#241c18'));
  const crystal = paint(new ConeGeometry(0.075, 0.2, 6).translate(0, 1.19, -0.12), lit ? '#8ff5ff' : JADE);
  const root = paint(new ConeGeometry(0.075, 0.2, 6).rotateX(Math.PI).translate(0, 0.99, -0.12), lit ? '#8ff5ff' : JADE);
  if (lit) glow.push(crystal, root, ...flames(3, 0.8).map((g) => g.rotateY(Math.PI / 2).translate(0.47, 0.3, -0.12)));
  else list.push(crystal, root, ...[flywheel().translate(0, WHEEL.y, WHEEL.z)]);
  return list;
}

/** One part of a house in the house's own axes. `bright` collects what glows. */
function part(h: Home, p: Piece, bright: BufferGeometry[], lit: boolean): BufferGeometry[] {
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
      for (let i = 0; i < 5; i++) bright.push(paint(new ConeGeometry(0.055 + (i % 2) * 0.03, 0.2 + (i % 3) * 0.05, 5).translate(i ? 0.09 : 0, 0.25, 0).rotateY(i * 1.57), FLAME).translate(x, y, z));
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
      const list = [box(1.1, 0.05, 0.72, 0, 0.71, 0, '#7b5032'), box(0.94, 0.08, 0.56, 0, 0.65, 0, WOOD)];
      for (const a of [-0.44, 0.44]) for (const b of [-0.26, 0.26]) list.push(box(0.07, 0.68, 0.07, a, 0.34, b, WOOD));
      list.push(lathe([[0, 0], [0.05, 0], [0.08, 0.05], [0.06, 0.1], [0.02, 0.115], [0, 0.13]], '#3f6f75', 14).translate(0.1, 0.735, 0));
      for (const [a, b] of [[-0.2, 0.15], [-0.25, -0.14]]) list.push(lathe([[0, 0], [0.025, 0], [0.04, 0.05], [0.034, 0.05], [0, 0.015]], PORCELAIN, 12).translate(a!, 0.735, b!));
      for (const s of [-1, 1]) list.push(stool().translate(0, 0, s * 0.74));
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
    case 'chair': out.push(...standing(chair(), levelAt(h, p.i, p.j))); break;
    case 'throne': out.push(...standing(throne(), levelAt(h, p.i, p.j))); break;
    case 'shelf': out.push(...standing(shelf(p.i * 7 + p.j), levelAt(h, p.i, p.j))); break;
    case 'rug': out.push(...standing([box(1.5, 0.012, 2, 0, 0.008, 0, RED), box(1.3, 0.014, 2, 0, 0.009, 0, '#7a3430'), ...[-0.69, 0.69].map((a) => box(0.05, 0.016, 2, a, 0.01, 0, '#b8924f'))], levelAt(h, p.i, p.j))); break;
    case 'workbench': out.push(...standing(workbench(), levelAt(h, p.i, p.j))); break;
    case 'anvil': out.push(...standing(anvil(), levelAt(h, p.i, p.j))); break;
    case 'kiln': case 'range': case 'kitchen': case 'generator': {
      const glow: BufferGeometry[] = [];
      const make = { kiln, range, kitchen, generator: (g: BufferGeometry[]) => generator(g, lit) }[p.k];
      const y = levelAt(h, p.i, p.j);
      out.push(...standing(make(glow), y));
      bright.push(...standing(glow, y));
      break;
    }
    case 'lamp': {
      const [lx, lz] = lanternSpot(p);
      const y = levelAt(h, p.i, p.j);
      const list = [lathe([[0, 0], [0.16, 0], [0.16, 0.03], [0.05, 0.07], [0.03, 0.12], [0, 0.12]], BRONZE, 12), rod(0.018, 0.018, 1.4, IRON, 6).translate(0, 0.78, 0), lathe([[0.15, 1.46], [0.17, 1.47], [0.05, 1.53], [0.02, 1.6], [0, 1.61]].reverse() as [number, number][], BRONZE, 12), lathe([[0, 1.43], [0.1, 1.43], [0.11, 1.46], [0, 1.46]], BRONZE, 12)];
      for (let i = 0; i < 4; i++) list.push(rod(0.006, 0.006, 0.34, BRONZE, 4).translate(0.125, 1.3, 0).rotateY(i * 1.571));
      const bulb = ball(0.11, lit ? '#ffffff' : '#c9c2ae', 1, 1.35, 1, 10).translate(0, 1.3, 0);
      out.push(...list.map((g) => g.translate(lx, y, lz)));
      (lit ? bright : out).push(bulb.translate(lx, y, lz));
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
export function homeModel(h: Home, only?: Piece, lit = false, inside = false): Shape | null {
  const bright: BufferGeometry[] = [];
  const parts: BufferGeometry[] = [];
  const posts = new Set<string>();
  for (const p of only ? [only] : h.pieces) {
    const list = part(h, p, bright, lit);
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
  // Lamps in old houses burn by themselves, and nobody sees under their floors.
  const roofed = inside ? null : only ? (only.k === 'roof' ? { ...h, pieces: [only] } : null) : h;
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

/** The inside of an old building in the axes of its corner square: shell and furniture. `light` is the paper of its windows. */
export function roomModel(r: Room): Shape & { light: BufferGeometry } {
  const [w, d] = [r.w * CELL, r.d * CELL];
  const [x, z] = [w / 2 - 1, d / 2 - 1];
  const y = ROOM_Y;
  const top = y + r.tall;
  const palace = r.style === 'palace';
  const look = {
    palace: { frame: RED, wall: '#e6d9b8', low: '#6d332c', floor: ['#7d5238', '#85593d'], roof: '#54362a' },
    house: { frame: WOOD, wall: PAPER, low: '#7d5a3c', floor: ['#8a6443', '#94704c'], roof: '#5a3d2a' },
    hut: { frame: '#57483a', wall: '#c9ae86', low: '#a98d68', floor: ['#8d7350', '#957b57'], roof: '#8a7146' },
  }[r.style];
  const parts: BufferGeometry[] = [];
  const light: BufferGeometry[] = [];
  const boards = Math.round(w / 0.4);
  for (let i = 0; i < boards; i++) parts.push(box(w / boards - 0.008, 0.06, d, -1 + ((i + 0.5) / boards) * w, y - 0.03, z, look.floor[i % 2]!));
  parts.push(box(w, 0.02, d, x, y - 0.07, z, DARK), box(w, 0.1, d, x, top + 0.05, z, look.roof));
  for (let j = 0; j <= r.d; j++) parts.push(box(w, 0.2, 0.16, x, top - 0.1, j * CELL - 1, look.frame));
  if (palace) for (let i = 1; i < r.w; i++) parts.push(box(0.1, 0.12, d, i * CELL - 1, top - 0.05, z, look.frame));
  /** A box without its two ends, which meet the next one or a post. */
  const strip = (...a: Parameters<typeof box>): BufferGeometry => {
    const g = box(...a);
    // Two sides of two triangles come first.
    for (const [name, v] of Object.entries(g.attributes)) g.setAttribute(name, new BufferAttribute((v.array as Float32Array).slice(12 * v.itemSize), v.itemSize));
    return g;
  };
  /** One bay of a wall, built along x and looking along +z. */
  const bay = (kind: 'wall' | 'window' | 'door'): { solid: BufferGeometry[]; light: BufferGeometry[] } => {
    const list = [box(0.2, r.tall, 0.2, -1, r.tall / 2, 0, look.frame), strip(2, 0.16, 0.16, 0, r.tall - 0.28, 0.02, look.frame), strip(2, 0.1, 0.12, 0, 0.05, 0.02, look.frame)];
    const glass: BufferGeometry[] = [];
    if (kind === 'door') {
      // Two leaves with lattice; the paper glows with the light outside.
      for (const s of [-1, 1]) {
        glass.push(box(0.76, 1.25, 0.02, s * 0.42, 1.55, 0, '#ffffff'));
        list.push(box(0.8, 0.8, 0.07, s * 0.42, 0.5, 0.02, look.low), box(0.06, 2.3, 0.1, s * 0.03, 1.15, 0.03, look.frame), box(0.07, 2.3, 0.12, s * 0.84, 1.15, 0.03, look.frame), paint(new TorusGeometry(0.06, 0.012, 5, 14).translate(s * 0.14, 1.02, 0.1), BRONZE));
        for (let i = -1; i <= 1; i++) list.push(box(0.025, 1.25, 0.03, s * 0.42 + i * 0.19, 1.55, 0.03, look.frame));
        for (const h of [1.2, 1.55, 1.9]) list.push(box(0.76, 0.025, 0.03, s * 0.42, h, 0.03, look.frame));
      }
      list.push(box(1.8, 0.12, 0.14, 0, 2.28, 0.03, look.frame), strip(2, r.tall - 2.3, 0.06, 0, (r.tall + 2.3) / 2, 0, look.wall));
      return { solid: list, light: glass };
    }
    list.push(strip(2, r.tall, 0.06, 0, r.tall / 2, -0.03, look.wall), strip(1.9, 0.84, 0.05, 0, 0.5, 0.02, look.low), strip(1.94, 0.08, 0.12, 0, 0.95, 0.03, look.frame));
    if (kind === 'window') {
      glass.push(box(1.3, 0.94, 0.02, 0, 1.52, 0.015, '#ffffff'));
      for (const s of [-1, 1]) list.push(box(0.07, 1.06, 0.1, s * 0.68, 1.52, 0.04, look.frame), box(1.4, 0.07, 0.1, 0, 1.52 + s * 0.5, 0.04, look.frame));
      for (let i = -2; i <= 2; i++) list.push(box(0.025, 0.94, 0.03, i * 0.22, 1.52, 0.035, look.frame));
      for (const h of [1.3, 1.52, 1.74]) list.push(box(1.3, 0.025, 0.03, 0, h, 0.035, look.frame));
    }
    return { solid: list, light: glass };
  };
  // Windows where no tall furniture stands in front of them.
  const tall = (i: number, j: number): boolean => r.home.pieces.some((p) => p.i === i && p.j === j && ['shelf', 'kitchen', 'throne', 'kiln', 'range'].includes(p.k));
  const side = (n: number, turn: number, at: (i: number) => [number, number], open: (i: number) => 'wall' | 'window' | 'door') => {
    for (let i = 0; i < n; i++) {
      const b = bay(open(i));
      const [bx, bz] = at(i);
      const set = (g: BufferGeometry) => g.rotateY(turn).translate(bx, y, bz);
      parts.push(...b.solid.map(set));
      light.push(...b.light.map(set));
    }
  };
  const pane = (i: number, j: number, every: number) => (tall(i, j) || every % 2 ? 'wall' : 'window');
  side(r.w, 0, (i) => [i * CELL, -0.95], (i) => pane(i, 0, i));
  side(r.w, Math.PI, (i) => [i * CELL, d - 1.05], (i) => (i === Math.floor(r.w / 2) ? 'door' : pane(i, r.d - 1, i + Math.floor(r.w / 2) + 1)));
  side(r.d, Math.PI / 2, (j) => [-0.95, j * CELL], (j) => pane(0, j, j + 1));
  side(r.d, -Math.PI / 2, (j) => [w - 1.05, j * CELL], (j) => pane(r.w - 1, j, j + 1));
  for (const [i, j] of pillars(r)) parts.push(
    post(0.2, r.tall, i * CELL, j * CELL, y, RED), rod(0.3, 0.26, 0.24, STONE, 14).translate(i * CELL, y + 0.12, j * CELL),
    ...[0.5, r.tall - 0.7].map((h) => rod(0.215, 0.215, 0.12, '#c9a253', 14).translate(i * CELL, y + h, j * CELL)), box(0.9, 0.2, 0.24, i * CELL, top - 0.3, j * CELL, '#3f6e62'), box(0.24, 0.2, 0.9, i * CELL, top - 0.3, j * CELL, '#3f6e62'),
  );
  if (palace) {
    // Banners of the sect between the windows, and a painted sun behind the seat of honour.
    for (let i = 1; i < r.w - 1; i += 2) for (const s of [-1, 1]) {
      const [bx, bz] = [i * CELL + s * CELL / 2, -0.82];
      if (Math.abs(bx - x) < 1.2 || r.tall < 5) continue;
      parts.push(box(0.56, 2.2, 0.02, bx, y + r.tall - 1.75, bz, '#3f6e62'), box(0.44, 2.05, 0.025, bx, y + r.tall - 1.75, bz + 0.003, '#335a50'), box(0.7, 0.05, 0.05, bx, y + r.tall - 0.62, bz, BRONZE), box(0.6, 0.06, 0.04, bx, y + r.tall - 2.86, bz, BRONZE));
      parts.push(paint(new CylinderGeometry(0.15, 0.15, 0.03, 20).rotateX(Math.PI / 2).translate(bx, y + r.tall - 1.6, bz + 0.01), '#c9a253'));
    }
    if (r.tall > 5) parts.push(box(2.9, 2.3, 0.05, x, y + 2.9, -0.86, '#c9a253'), box(2.7, 2.1, 0.06, x, y + 2.9, -0.85, '#e9dcbb'), paint(new CylinderGeometry(0.62, 0.62, 0.05, 32).rotateX(Math.PI / 2).translate(x, y + 3.15, -0.83), '#b9584a'),
      ...[-0.9, -0.35, 0.3, 0.85].map((a, i) => paint(new ConeGeometry(0.4 + (i % 2) * 0.1, 0.8 + (i % 2) * 0.35, 3).scale(1, 1, 0.03).translate(x + a, y + 2.28 + (i % 2) * 0.16, -0.81 + i * 0.004), i % 2 ? '#4b6f78' : '#6d929a')));
  }
  // A mat in front of the door, and scrolls where the wall is bare.
  parts.push(box(1.2, 0.015, 0.7, Math.floor(r.w / 2) * CELL, y + 0.008, d - 1.5, '#9a8450'));
  const inner = homeModel(r.home, undefined, true, true)!;
  return {
    solid: mergeGeometries([inner.solid, ...parts.map(plainAttributes)].map((g) => (g.index ? g.toNonIndexed() : g))),
    bright: inner.bright, light: mergeGeometries(light.map(plainAttributes)),
  };
}

/** Many copies of small things as one drawing. */
export function stamp(list: readonly { geo: BufferGeometry; at: Matrix4 }[]): BufferGeometry | null {
  return list.length ? mergeGeometries(list.map(({ geo, at }) => geo.clone().applyMatrix4(at))) : null;
}
