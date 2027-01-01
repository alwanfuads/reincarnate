import { WATER_Y, WORLD_SEED } from './constants';
import { createRng, lerp, smoothstep } from './math';
import { noise } from './noise';

/**
 * The river valley before the sanctuary's gate: a walled village in a river bend, ringed by
 * stone pillars, groves and dirt roads. Drawn from a map, so positions are map pixels turned
 * into sanctuary-local metres (+z leads away from the castle).
 */
const K = 0.386;
type P = readonly [number, number];
const at = (u: number, v: number): P => [(u - 881) * K, 212 + v * K];
const line = (...p: number[]): P[] => Array.from({ length: p.length / 2 }, (_, i) => at(p[i * 2]!, p[i * 2 + 1]!));
const S = WORLD_SEED + 700;

/** 1 inside the valley, 0 in the wilds. Local coordinates. */
export function valleyWeight(x: number, z: number): number {
  const dx = Math.max(0, Math.abs(x) - 335);
  const dz = Math.max(0, Math.abs(z - 378) - 165);
  return dx + dz === 0 ? 1 : smoothstep(120, 0, Math.hypot(dx, dz));
}

interface Course { bend?: readonly number[]; hw: number; at: readonly P[]; box: readonly [number, number, number, number] }
const course = (hw: number, pts: P[]): Course => ({
  hw, at: pts,
  box: [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))],
});
/**
 * Where the water comes from and goes: one fall drops from the eastern cliffs, a smaller one from the
 * western hills, and a brook arrives from the sanctuary's ponds. All of it leaves through a gorge in
 * the south. The short arm beside the village is an old channel, cut off and still.
 */
const RIVERS: readonly Course[] = ([
  course(15, line(-335, 352, -240, 340, -130, 350, 0, 360, 110, 372, 230, 395, 330, 440, 410, 520, 500, 600, 590, 665, 690, 705, 800, 700, 930, 675, 1050, 655, 1160, 640, 1270, 625, 1390, 600, 1500, 545, 1600, 480, 1700, 380, 1762, 310, 1862, 222)),
  course(9.5, line(430, 500, 462, 420, 478, 350, 530, 285, 620, 258, 720, 240, 810, 215, 890, 190, 938, 140, 945, 70, 948, 10)),
  course(12, line(1108, 405, 1135, 470, 1155, 540, 1160, 640)),
  course(17, line(1105, 660, 1118, 760, 1122, 860, 1110, 1000, 1060, 1110, 1085, 1230, 1190, 1330, 1290, 1440)),
] as Course[]).flatMap(flowing);

/** Dirt roads: half width and course. */
const ROADS: readonly Course[] = [
  course(2, line(887, -18, 850, 30, 800, 70, 760, 100)),
  course(1.8, line(0, 235, 60, 215, 130, 120, 215, 45, 300, 90, 430, 145, 560, 105, 700, 95, 820, 103, 878, 128, 902, 139)),
  course(1.8, line(974, 167, 1040, 180, 1120, 190, 1140, 110, 1230, 60, 1420, 20, 1500, 80, 1650, 125, 1762, 140)),
  course(1.8, line(1120, 190, 1130, 260, 1200, 340, 1240, 420, 1300, 490, 1212, 534)),
  course(1.8, line(1104, 534, 1060, 525, 950, 515, 860, 502, 780, 502, 762, 560, 752, 628)),
  course(1.7, line(1300, 490, 1400, 450, 1480, 390, 1510, 350, 1490, 290, 1430, 210, 1430, 130, 1500, 80)),
  course(1.5, line(1510, 350, 1572, 385, 1580, 402)),
  course(1.6, line(60, 215, 100, 260, 230, 300, 340, 270, 430, 200, 430, 145)),
  course(1.6, line(860, 502, 885, 455, 925, 400, 885, 360, 795, 352, 775, 425, 705, 488, 570, 470)),
  course(1.7, line(150, 450, 112, 500, 120, 600, 40, 690, 130, 740, 280, 710, 420, 760, 560, 820, 900, 830, 1045, 800)),
  course(1.7, line(1190, 815, 1350, 800, 1500, 770, 1600, 720, 1680, 660, 1630, 570)),
];

/** Rounds a river's corners, notes how hard it turns where, and cuts it into short reaches that are quick to skip. */
function flowing(c: Course): Course[] {
  const n = c.at.length;
  const turn = c.at.map((b, i) => {
    const a = c.at[i - 1];
    const q = c.at[i + 1];
    if (!a || !q) return 0;
    const [ux, uz, vx, vz] = [b[0] - a[0], b[1] - a[1], q[0] - b[0], q[1] - b[1]];
    return (ux * vz - uz * vx) / (Math.hypot(ux, uz) * Math.hypot(vx, vz));
  });
  const pts: P[] = [];
  const bend: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const [p, a, b, q] = [c.at[Math.max(0, i - 1)]!, c.at[i]!, c.at[i + 1]!, c.at[Math.min(n - 1, i + 2)]!];
    for (let k = 0; k < 3; k++) {
      const t = k / 3;
      const on = (j: 0 | 1) => a[j] + 0.5 * t * (b[j] - p[j] + t * (2 * p[j] - 5 * a[j] + 4 * b[j] - q[j] + t * (3 * (a[j] - b[j]) + q[j] - p[j])));
      pts.push([on(0), on(1)]);
      bend.push(lerp(turn[i]!, turn[i + 1]!, t));
    }
  }
  pts.push(c.at[n - 1]!);
  bend.push(0);
  const out: Course[] = [];
  for (let i = 0; i < pts.length - 1; i += 8) out.push({ ...course(c.hw, pts.slice(i, i + 9)), bend: bend.slice(i, i + 9) });
  return out;
}

/** Side of the bend the last `nearest` ended on: positive inside it, negative outside. */
let inside = 0;
function nearest(list: readonly Course[], x: number, z: number, reach: number): number {
  let best = reach;
  inside = 0;
  for (const c of list) {
    const pad = c.hw + best;
    if (x < c.box[0] - pad || x > c.box[1] + pad || z < c.box[2] - pad || z > c.box[3] + pad) continue;
    for (let i = 0; i < c.at.length - 1; i++) {
      const [ax, az] = c.at[i]!;
      const dx = c.at[i + 1]![0] - ax;
      const dz = c.at[i + 1]![1] - az;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - c.hw;
      if (d >= best) continue;
      best = d;
      if (c.bend) inside = lerp(c.bend[i]!, c.bend[i + 1]!, t) * Math.sign(dx * (z - az) - dz * (x - ax));
    }
  }
  return best;
}
const ISLET = at(388, 545);
/** Distance to the river bank, negative over water, at most 30. */
export function bankDistance(x: number, z: number): number {
  const d = nearest(RIVERS, x, z, 30);
  if (d >= 30) return d;
  const isle = 7 - Math.hypot((x - ISLET[0]) / 1.5, z - ISLET[1]);
  return Math.max(d, isle) + noise(x / 15, z / 15, S + 1) * 2.4 + noise(x / 5, z / 5, S + 2) * 0.7;
}
/**
 * Distance to the bank, and how far the river builds or eats it: 1 on the inside of a bend, where slack
 * water drops its sand, -1 on the outside, where the current undercuts the bank.
 */
export function riverBank(x: number, z: number): [distance: number, build: number] {
  const d = bankDistance(x, z);
  return [d, d >= 30 ? 0 : Math.max(-1, Math.min(1, inside * 3.2))];
}
/** The cut-off arm beside the village. Local coordinates. */
export const OLD_CHANNEL = (x: number, z: number): boolean => x > 66 && x < 134 && z > 345 && z < 446;
/** Distance to the edge of a dirt road, at most 12. */
export const roadDistance = (x: number, z: number): number => nearest(ROADS, x, z, 12);

/** Weathered peaks: map position, radius and height in metres. */
const PEAKS = ([[245, 125, 30, 26], [945, 318, 34, 30], [1072, 312, 24, 22], [1245, 232, 34, 32], [1472, 672, 36, 30], [1622, 815, 24, 22], [45, 25, 40, 34]] as const)
  .map(([u, v, r, h]) => ({ p: at(u, v), r, h }));
/** Limestone pillars: x, z, radius, height. */
export const SPIRES: readonly (readonly [number, number, number, number])[] = ([
  [225, 78, 7, 30], [268, 185, 12, 34], [492, 195, 11, 30], [392, 325, 11, 38], [418, 395, 8, 26], [668, 292, 11, 36], [842, 238, 7, 34], [872, 300, 13, 38], [992, 312, 12, 42],
  [918, 262, 9, 30], [1332, 262, 14, 38], [1295, 205, 9, 28], [430, 12, 14, 36], [1546, 575, 12, 42], [1395, 690, 9, 26], [198, 590, 11, 30], [28, 760, 12, 36], [262, 815, 13, 32],
  [350, 775, 10, 36], [1645, 780, 12, 38], [1712, 90, 13, 40], [1560, 8, 14, 38], [500, 700, 8, 24], [1215, 835, 9, 28], [30, 470, 11, 30], [985, 815, 9, 24], [1190, 5, 11, 32],
] as const).map(([u, v, r, h]) => { const p = at(u, v); return [p[0], p[1], r, h] as const; });
const PITS: readonly P[] = ([[187, 212], [592, 184], [52, 78], [446, 75], [825, 47], [1033, 128], [1245, 160], [1167, 16], [1583, 50], [1598, 305], [1283, 400], [266, 374], [203, 498], [150, 690],
  [425, 680], [610, 786], [883, 776], [1255, 758], [1700, 582], [1380, 560]] as const).map(([u, v]) => at(u, v));

/** Where travellers arrive: the south bank, looking across the river at the village. */
export const OVERLOOK: P = at(772, 766);

const HEART = at(800, 460);
/** Ground height in local coordinates. */
export function valleyHeight(x: number, z: number): number {
  let h = 1 + noise(x / 46, z / 46, S + 3) * 1.5 + noise(x / 14, z / 14, S + 4) * 0.3;
  const town = Math.hypot((x - HEART[0]) / 105, (z - HEART[1]) / 52);
  h = lerp(0.9 + noise(x / 12, z / 12, S + 4) * 0.1, h, smoothstep(0.75, 1.15, town));
  for (const m of PEAKS) {
    const d = (Math.hypot(x - m.p[0], z - m.p[1]) / m.r) * (1 + noise(x / 13, z / 13, S + 5) * 0.3);
    if (d < 1) h += m.h * (1 - d) ** 1.25 * (0.86 + Math.abs(noise(x / 7, z / 7, S + 6)) * 0.4);
  }
  for (const p of PITS) {
    const d = Math.hypot(x - p[0], z - p[1]) / 4.6;
    if (d < 1.5) h += 0.5 * smoothstep(1.5, 1, d) * smoothstep(0.7, 1, d) - 1.5 * smoothstep(1, 0.35, d);
  }
  const [bank, build] = riverBank(x, z);
  if (bank < 19) {
    // A bar of sand slopes gently out of the water inside each bend; outside it the bank stands steep.
    let wide = build > 0 ? lerp(8, 19, build) : lerp(8, 4.6, -build);
    if (wide > 7) wide = Math.min(wide, 7 + Math.max(0, lotDistance(x, z) - 1) * 0.8);
    const up = smoothstep(0, wide, bank);
    const bar = Math.max(0, build);
    // The old channel has silted up to a few spans of water.
    const deep = OLD_CHANNEL(x, z) ? lerp(-4.9, -7.5, smoothstep(425, 446, z)) : -7.5;
    h = bank < 0 ? lerp(-3.4, deep, smoothstep(0, -9 - bar * 5, bank)) : lerp(-3.4, h, lerp(up, up * up, bar)) + 0.75 * bar * smoothstep(0, 3.5, bank) * (1 - up);
  }
  // Earth ramps meet both ends of each bridge.
  for (const b of ARCHES) for (const e of [b.a, b.b]) {
    const d = Math.hypot(x - e[0], z - e[1]) - b.hw - 1;
    if (d < 5) h = lerp(b.y - 0.06, h, smoothstep(0, 5, d));
  }
  return h;
}

/** Cascades that feed the river: from, to, width. */
export const SOURCES = [
  { x0: 452, z0: 256, x1: 376, z1: 291, width: 17 },
  { x0: -540, z0: 346, x1: -470, z1: 347, width: 10 },
] as const;
/** Basins they have dug at the foot of the cliffs: x, z, radius, how far the cliff stands back. */
const BASINS = [[374, 292, 15, 23], [-460, 347, 11, 13]] as const;

/** Beyond the valley floor the river runs between rock walls. */
export function gorgeHeight(x: number, z: number, h: number): number {
  if (h < -3) return h;
  const bank = bankDistance(x, z);
  const wall = Math.min(26, 7 + Math.max(0, h) * 0.22);
  if (bank < wall) h = bank < 0 ? lerp(-3.4, -6.5, smoothstep(0, -9, bank)) : lerp(-3.4, h, smoothstep(0, wall, bank));
  for (const [bx, bz, r, back] of BASINS) {
    const d = Math.hypot(x - bx, z - bz) + noise(x / 9, z / 9, S + 12) * 2.5 - r;
    if (d < back) h = Math.min(h, d < 0 ? lerp(-3.4, -6, smoothstep(0, -8, d)) : lerp(-3.4, h, smoothstep(back * 0.25, back, d)));
  }
  return h;
}

/** Arched timber bridges: both ends, half width, deck height at the ends, rise. */
export const ARCHES = [
  { a: at(893, 136), b: at(985, 171), hw: 2, y: 0.95, rise: 2.6 },
  { a: at(1096, 534), b: at(1220, 534), hw: 2.2, y: 0.95, rise: 3.2 },
] as const;

interface Lot { model: string; x: number; z: number; y: number; hx: number; hz: number; tall: number }
const lot = (model: string, u: number, v: number, hx: number, hz: number, tall: number, y = 0.9): Lot => { const p = at(u, v); return { model, x: p[0], z: p[1], y, hx, hz, tall }; };
/** Village buildings with their solid half extents. */
export const LOTS: readonly Lot[] = [
  lot('pagoda', 740, 365, 6.4, 6.4, 34),
  lot('watch', 615, 510, 3.2, 3.2, 15), lot('watch', 900, 540, 3.2, 3.2, 15), lot('watch', 1085, 572, 3.2, 3.2, 15, 0.6), lot('watch', 1057, 372, 3.2, 3.2, 15),
  lot('manor', 712, 440, 9.4, 6.4, 9), lot('manor', 802, 510, 9.4, 6.4, 9), lot('cottage', 622, 436, 5.4, 3.8, 6), lot('cottage', 676, 530, 5.4, 3.8, 6),
  lot('boathouse', 752, 640, 4, 4, 6), lot('hut', 972, 420, 3.1, 3.1, 5), lot('hut', 1012, 432, 3.1, 3.1, 5), lot('hut', 1040, 412, 3.1, 3.1, 5),
];
/** Palisades around the village; the gap is the gate. */
export const PALISADES: readonly (readonly P[])[] = [line(538, 440, 588, 482, 588, 540), line(684, 594, 738, 562), line(776, 562, 880, 592)];
/** Crop beds: centre and radii. */
export const FIELDS: readonly (readonly [number, number, number, number])[] = ([[940, 462, 8, 5], [1052, 452, 9, 6], [995, 492, 17, 6]] as const).map(([u, v, a, b]) => [...at(u, v), a, b] as const);
/** Round training ground. */
export const RING = { x: at(848, 425)[0], z: at(848, 425)[1], r: 12.5 } as const;

const lotDistance = (x: number, z: number): number => {
  let d = Math.hypot(x - RING.x, z - RING.z) - RING.r;
  for (const l of LOTS) d = Math.min(d, Math.max(Math.abs(x - l.x) - l.hx, Math.abs(z - l.z) - l.hz));
  for (const a of ARCHES) for (const e of [a.a, a.b]) d = Math.min(d, Math.hypot(x - e[0], z - e[1]) - 4);
  return d;
};
/** How much bare or tilled soil shows through. */
export function soilAt(x: number, z: number): number {
  let s = smoothstep(1.4, -0.4, roadDistance(x, z) + noise(x / 4, z / 4, S + 9) * 0.7);
  s = Math.max(s, smoothstep(0.5, -1, Math.hypot(x - RING.x, z - RING.z) - RING.r));
  for (const [fx, fz, a, b] of FIELDS) s = Math.max(s, smoothstep(1.1, 0.95, Math.hypot((x - fx) / a, (z - fz) / b)) * 0.9);
  return s;
}
/** Hollows where the limestone has sunk in: rain gathers there, so they stay green and damp. */
export function hollowAt(x: number, z: number): number {
  let s = 0;
  for (const p of PITS) s = Math.max(s, smoothstep(5.6, 3, Math.hypot(x - p[0], z - p[1])));
  return s;
}

type Tree = 'broadleaf' | 'sakura' | 'bamboo';
const grove = (kind: Tree, ...v: number[]): { kind: Tree; x: number; z: number; rx: number; rz: number }[] =>
  Array.from({ length: v.length / 4 }, (_, i) => { const p = at(v[i * 4]!, v[i * 4 + 1]!); return { kind, x: p[0], z: p[1], rx: v[i * 4 + 2]! * K, rz: v[i * 4 + 3]! * K }; });
const GROVES = [
  ...grove('sakura', 690, 30, 80, 48, 1590, 190, 140, 75, 20, 180, 45, 45, 50, 272, 65, 42, 532, 745, 70, 50, 10, 590, 45, 60, 505, 848, 60, 40, 1370, 840, 115, 40, 1600, 362, 34, 30, 1672, 300, 30, 24),
  ...grove('broadleaf', 155, 150, 62, 50, 335, 145, 65, 60, 245, 235, 45, 40, 750, 148, 125, 45, 570, 352, 92, 68, 620, 595, 70, 52, 972, 590, 95, 50, 1010, 222, 105, 42, 1310, 92, 125, 62, 250, 620, 125, 55,
    1152, 350, 45, 50, 1400, 300, 75, 55, 1005, 742, 72, 40, 830, 752, 60, 36, 1725, 462, 50, 80, 1612, 615, 55, 60, 1080, 45, 55, 55, 60, 455, 45, 55, 1695, 735, 40, 50, 262, 755, 85, 40, 940, 835, 75, 24, 1480, 560, 40, 30),
  ...grove('bamboo', 500, 62, 55, 60, 322, 358, 30, 65, 470, 222, 50, 45, 210, 445, 55, 30, 1275, 560, 62, 42, 1480, 425, 30, 45, 715, 745, 75, 36, 1212, 462, 40, 50, 1200, 720, 32, 45, 1110, 75, 32, 42,
    1345, 425, 50, 30, 388, 545, 22, 10, 480, 690, 30, 45, 1300, 700, 45, 25, 1180, 420, 25, 40, 20, 700, 25, 35),
];

export interface ValleyPlant { kind: 'sakura' | 'broadleaf' | 'bamboo' | 'cloud' | 'pine' | 'bush' | 'rock'; x: number; z: number; scale: number; tall: number; tint: number; sink: number }

/** What one random sample of the valley grows, if anything. */
export function valleyPlant(x: number, z: number, roll: number, chance: number, size: number, tint: number): ValleyPlant | null {
  const [bank, build] = riverBank(x, z);
  const road = roadDistance(x, z);
  // An open window in the trees in front of the overlook, widening towards the water.
  const ahead = OVERLOOK[1] + 9 - z;
  if (ahead > 0 && ahead < 60 && Math.abs(x - OVERLOOK[0]) < 5 + ahead * 0.55) return chance > 0.9 ? { kind: 'rock', x, z, scale: 0.4 + size * 0.7, tall: 0.3 + size * 0.5, tint: 0.5 + tint * 0.5, sink: 0.15 } : null;
  if (bank < 1 || road < 1.2 || lotDistance(x, z) < 2.5) return null;
  const plant = (kind: ValleyPlant['kind'], scale: number, sink = 0.08, tall = scale): ValleyPlant => ({ kind, x, z, scale, tall, tint, sink });
  const bush = () => { const s = 0.16 + size * 0.2; return plant('bush', s, s * 2.6); };
  for (const [fx, fz, a, b] of FIELDS) if (Math.hypot((x - fx) / (a + 1.5), (z - fz) / (b + 1.5)) < 1) return null;
  for (const [sx, sz, r] of SPIRES) {
    const d = Math.hypot(x - sx, z - sz) - r;
    if (d < 9) return chance < 0.55 ? (roll < 0.35 ? plant('cloud', 0.5 + size * 0.45) : roll < 0.6 ? plant('bamboo', 0.7 + size * 0.4) : roll < 0.8 ? plant('rock', 0.5 + size * 1.6, 0.3) : bush()) : null;
  }
  for (const g of GROVES) {
    const d = Math.hypot((x - g.x) / g.rx, (z - g.z) / g.rz) + noise(x / 9, z / 9, S + 10) * 0.22;
    if (d > 1 || road < 2.6) continue;
    if (chance < (g.kind === 'sakura' ? 0.42 : 0.8)) return plant(g.kind, (g.kind === 'bamboo' ? 0.9 : g.kind === 'sakura' ? 1 : 0.95) + size * 0.6);
    return chance > 0.94 ? bush() : null;
  }
  // The current washes stones out of the steep banks; shrubs root where the ground stays moist.
  if (bank < 5 && build < 0.15 && chance > 0.8 && noise(x / 10, z / 10, S + 13) > 0) return plant('rock', 0.3 + size * size * 1.1, 0.2);
  if (bank < 5 + build * 9) return bank > 3 && build < 0.4 && chance > 0.9 ? bush() : null;
  const town = Math.hypot((x - HEART[0]) / 105, (z - HEART[1]) / 52) < 0.95;
  if (chance > (road < 4 || bank < 14 ? 0.95 : 0.993)) return bush();
  if (!town && chance < 0.03 && road > 3) return roll < 0.45 ? plant('broadleaf', 0.7 + size * 0.4) : roll < 0.7 ? plant('cloud', 0.7 + size * 0.4) : plant('bamboo', 0.7 + size * 0.3);
  return null;
}

let fixed: ValleyPlant[] | undefined;
/** Crops in rows, and a few trees by hand. */
export function valleySet(): readonly ValleyPlant[] {
  if (fixed) return fixed;
  const out: ValleyPlant[] = [];
  const rng = createRng(S + 11);
  for (const [fx, fz, a, b] of FIELDS) {
    for (let z = -b; z <= b; z += 1.9) for (let x = -a; x <= a; x += 1.35) {
      if (Math.hypot(x / a, z / b) < 0.95) out.push({ kind: 'bush', x: fx + x + rng() * 0.3, z: fz + z, scale: 0.13, tall: 0.1 + rng() * 0.05, tint: rng() * 0.49, sink: 0.36 });
    }
  }
  for (const [u, v, s] of [[768, 458, 0.6], [950, 395, 0.8], [865, 527, 0.5], [700, 395, 0.7]] as const) { const p = at(u, v); out.push({ kind: 'cloud', x: p[0], z: p[1], scale: s, tall: s, tint: rng(), sink: 0.08 }); }
  // Pines and blossom crown the pillars.
  SPIRES.forEach(([x, z, r, h], i) => {
    for (let k = 0; k < 4; k++) {
      const a = k * 1.7 + i;
      const d = k ? r * 0.34 : 0;
      const s = (k ? 0.55 : 0.8) + rng() * 0.3;
      out.push({ kind: (i + k) % 5 === 0 ? 'sakura' : 'cloud', x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, scale: s, tall: s, tint: rng(), sink: -(h * (k ? 0.74 : 0.93) - 3.6) });
    }
  });
  return (fixed = out);
}

/** Collision boxes of the village, as in the sanctuary's list. */
export function valleyBoxes(): [number, number, number, number, number, number][] {
  const out: [number, number, number, number, number, number][] = LOTS.map((l) => [l.x, l.y + l.tall / 2 - 1, l.z, l.hx, l.tall / 2 + 1, l.hz]);
  // Jetty beside the dock house; its deck lies 1.9 m above the water.
  const [bx, bz] = at(752, 640);
  out.push([bx + 6.2, WATER_Y + 1.57, bz + 7.3, 2, 0.35, 8.4]);
  return out;
}
/** Points along which fences stand: consecutive pairs make one panel. */
export function fenceRuns(): P[][] {
  const ring = Array.from({ length: 17 }, (_, i): P => { const a = ((i + 0.5) / 18) * 6.283 + Math.PI / 2; return [RING.x + Math.cos(a) * RING.r, RING.z + Math.sin(a) * RING.r]; });
  return [...PALISADES.map((p) => [...p]), ring];
}
