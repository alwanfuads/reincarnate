import { WORLD_SEED } from './constants';
import { clamp, lerp, smoothstep } from './math';
import { noise } from './noise';

/**
 * Where the two old powers had their seats: the palace of the demons on an island of rock in a moat of lava, with its dead
 * city before the gate, and the palace of the ice above its long stair. Each has its own axes: +v leads out of the front door.
 */
export interface Site { x: number; z: number; y: number; yaw: number }
export const INFERNO: Site = { x: -1700, z: -2090, y: 34, yaw: 1.235 };
export const BOREAL: Site = { x: 1690, z: -2135, y: 40, yaw: Math.PI / 2 };
export const intoSite = (s: Site, x: number, z: number): [u: number, v: number] => {
  const [c, n, dx, dz] = [Math.cos(s.yaw), Math.sin(s.yaw), x - s.x, z - s.z];
  return [dx * c - dz * n, dx * n + dz * c];
};
export const outOfSite = (s: Site, u: number, v: number): [x: number, z: number] => {
  const [c, n] = [Math.cos(s.yaw), Math.sin(s.yaw)];
  return [s.x + u * c + v * n, s.z - u * n + v * c];
};

const S = WORLD_SEED + 900;
/** The moat: inner rim, edges of its floor and outer rim, from the middle of the palace. */
export const MOAT = { rim: 46.5, in: 51, out: 60, edge: 66, floor: 13 } as const;
export const moatAt = (x: number, z: number): number => Math.hypot(x - INFERNO.x, z - INFERNO.z) + noise(x / 11, z / 11, S) * 2.2 + noise(x / 4, z / 4, S + 1) * 0.6;
/** The bridge over it, along v: both ends, half its width, and how far its middle rises. */
export const SPAN = { v0: 43, v1: 70, hw: 3.4, rise: 2.2, y0: INFERNO.y + 0.12, y1: 32.75 } as const;
export const spanY = (v: number): number => {
  const t = clamp((v - SPAN.v0) / (SPAN.v1 - SPAN.v0), 0, 1);
  return lerp(SPAN.y0, SPAN.y1, t) + SPAN.rise * (1 - (t * 2 - 1) ** 2);
};
/** The street of the dead city runs on from the bridge. */
export const STREET = { end: 152, hw: 4.6, y: 32.6 } as const;
/** Still waters: a lake as red as blood, and a pond half under ice. Middle and half axes on the site, then the level. */
export interface Mere { site: Site; u: number; v: number; ru: number; rv: number; y: number; deep: number }
export const BLOOD: Mere = { site: INFERNO, u: -64, v: 104, ru: 27, rv: 21, y: 32.25, deep: 0.75 };
export const LOTUS: Mere = { site: BOREAL, u: -27, v: 126, ru: 21, rv: 15, y: -1.15, deep: 0.7 };
/** 1 on the shore, less inside. */
export const mereShore = (m: Mere, x: number, z: number): number => {
  const [u, v] = intoSite(m.site, x, z);
  return Math.hypot((u - m.u) / m.ru, (v - m.v) / m.rv) * (1 + noise(x / 12, z / 12, S + 4) * 0.2 + noise(x / 4, z / 4, S + 5) * 0.05);
};
/** The stair up to the palace of the ice: along v, half its width, height of its foot. */
export const STAIR = { v0: 32, v1: 98, hw: 5, foot: 3.4 } as const;
export const stairY = (v: number): number => lerp(BOREAL.y, STAIR.foot, clamp((v - STAIR.v0) / (STAIR.v1 - STAIR.v0), 0, 1));
/** A cave of clear ice beside the pond; it opens towards the middle of the site. */
export const CAVE = { u: 36, v: 112, r: 9, y: 14 } as const;
/** How far from the middle of the terrace, measured so that it has rounded corners. */
const court = (u: number, v: number): number => (u ** 4 + v ** 4) ** 0.25;

const close = (s: Site, x: number, z: number, r: number): boolean => Math.abs(x - s.x) < r && Math.abs(z - s.z) < r;
const mere = (m: Mere, x: number, z: number, h: number): number => {
  const e = mereShore(m, x, z);
  return e > 1.7 ? h : e < 1 ? lerp(m.y - m.deep, m.y, smoothstep(0.55, 1, e)) : lerp(m.y, h, smoothstep(1, 1.7, e));
};
/** The ground as it was worked for both palaces, over `h`, the ground as it lay. */
export function realmHeight(x: number, z: number, h: number): number {
  if (z > -1900) return h;
  if (close(INFERNO, x, z, 190)) {
    const [u, v] = intoSite(INFERNO, x, z);
    const town = smoothstep(62, 46, Math.abs(u)) * smoothstep(60, 74, v) * smoothstep(158, 140, v);
    const street = smoothstep(13, 5.5, Math.abs(u)) * smoothstep(60, 70, v) * smoothstep(166, 148, v);
    h = lerp(h, STREET.y + noise(x / 9, z / 9, S + 2) * 0.35, town * 0.96);
    h = lerp(h, STREET.y, street);
    h = mere(BLOOD, x, z, h);
    const r = moatAt(x, z);
    if (r < 100) {
      if (r > 56) h = lerp(MOAT.floor, lerp(Math.max(h, 30), h, smoothstep(66, 100, r)), smoothstep(MOAT.out, MOAT.edge, r));
      else h = lerp(INFERNO.y, MOAT.floor, smoothstep(MOAT.rim, MOAT.in, r));
    }
    return h;
  }
  if (close(BOREAL, x, z, 190)) {
    const [u, v] = intoSite(BOREAL, x, z);
    h = lerp(h, BOREAL.y, smoothstep(44, 35, court(u, v) + noise(x / 9, z / 9, S + 3) * 3));
    if (v > 30 && v < 112) h = lerp(h, stairY(v), smoothstep(14, 6.5, Math.abs(u)) * smoothstep(112, 99, v));
    h = lerp(CAVE.y, h, smoothstep(CAVE.r + 1, CAVE.r * 2.3, Math.hypot(u - CAVE.u, v - CAVE.v)));
    return mere(LOTUS, x, z, h);
  }
  return h;
}
/** Lava as the builders led it, over `own`, what the land has by itself. */
export function realmLava(x: number, z: number, own: number): number {
  if (!close(INFERNO, x, z, 190)) return own;
  const r = moatAt(x, z);
  if (r < 74) return smoothstep(MOAT.in, MOAT.in + 1.6, r) * smoothstep(MOAT.out, MOAT.out - 1.6, r);
  const [u, v] = intoSite(INFERNO, x, z);
  return v > 60 && v < 160 && Math.abs(u) < 62 || mereShore(BLOOD, x, z) < 1.7 ? 0 : own;
}

/** A house of the dead city or the ice: its middle, which way its door looks (a turn added to the site's), width, depth, storeys. */
export interface House { site: Site; u: number; v: number; turn: number; w: number; d: number; tall: 1 | 2 }
const street = (u: number, v: number, w: number, d: number, tall: 1 | 2): House => ({ site: INFERNO, u, v, turn: u > 0 ? -Math.PI / 2 : Math.PI / 2, w, d, tall });
export const HOUSES: readonly House[] = [
  street(-17, 82, 11, 8, 2), street(17.5, 84, 12, 9, 1), street(-16.5, 99, 10, 7.5, 1), street(18, 102, 11, 8.5, 2), street(-17.5, 116, 12, 8.5, 1), street(17, 119, 10, 7.5, 1),
  street(39, 92, 11, 8, 1), street(38, 112, 10, 8, 2),
  { site: BOREAL, u: -27, v: 13, turn: Math.PI / 2, w: 11, d: 8, tall: 1 }, { site: BOREAL, u: 27, v: 13, turn: -Math.PI / 2, w: 11, d: 8, tall: 1 },
];
/** Half the width and depth of the lowest hall of each palace, the height of the platform it stands on, and of its walls. */
export const PALACE = { inferno: { w: 22, d: 14, base: 1.8, wall: 9 }, boreal: { w: 16, d: 11, base: 1.5, wall: 6 } } as const;
/** Steps lead up to the platform, this far out from its edge. */
export const STOOP = 4.2;

/** Islands that hang over both lands: place, height, radius. */
export interface Isle { site: Site; x: number; y: number; z: number; r: number; yaw: number }
const isle = (site: Site, u: number, v: number, y: number, r: number): Isle => {
  const [x, z] = outOfSite(site, u, v);
  return { site, x, y, z, r, yaw: site.yaw + Math.atan2(-u, 260 - v) };
};
export const ISLANDS: readonly Isle[] = [
  isle(INFERNO, -84, -46, 124, 25), isle(INFERNO, 74, -58, 148, 22), isle(INFERNO, 122, 22, 112, 13),
  isle(BOREAL, -74, -26, 112, 23), isle(BOREAL, 72, -40, 128, 20), isle(BOREAL, 112, 16, 98, 12),
];

/** Pillars that stone dragons wind around, in pairs beside the ways. */
export const PILLARS: readonly (readonly [Site, number, number])[] = [
  [INFERNO, -6.6, 74], [INFERNO, 6.6, 74], [INFERNO, -7.2, 108], [INFERNO, 7.2, 108], [INFERNO, -13, 25], [INFERNO, 13, 25],
  [BOREAL, -8.2, 31], [BOREAL, 8.2, 31], [BOREAL, -8, 103], [BOREAL, 8, 103],
];
/** Gates over the ways: middle, half the distance between the posts. */
export const LANDGATES: readonly (readonly [Site, number, number])[] = [[INFERNO, 138, 5.6], [BOREAL, 149, 5.6]];
/** The rope bridge between the two greater islands of the ice: `n` lengths, hanging `sag` low in the middle. */
export const ROPE = { from: 3, to: 4, n: 22, sag: 9, hw: 1.3 } as const;
export function ropeAt(t: number): [x: number, y: number, z: number] {
  const [a, b] = [ISLANDS[ROPE.from]!, ISLANDS[ROPE.to]!];
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const [s, e] = [(a.r * 0.8) / len, 1 - (b.r * 0.8) / len];
  const k = lerp(s, e, t);
  return [lerp(a.x, b.x, k), lerp(a.y, b.y, t) + 0.1 - ROPE.sag * (1 - (t * 2 - 1) ** 2), lerp(a.z, b.z, k)];
}

/** True where nothing may grow or lie: on paving, in houses and still waters. */
export function builtUp(x: number, z: number): boolean {
  if (z > -1900) return false;
  if (close(INFERNO, x, z, 190)) {
    const [u, v] = intoSite(INFERNO, x, z);
    return moatAt(x, z) < MOAT.edge + 2 || (v > 60 && v < 156 && Math.abs(u) < 7.5) || mereShore(BLOOD, x, z) < 1.08 || inHouse(INFERNO, u, v) || (v > 131 && v < 146 && Math.abs(u) < 11);
  }
  if (close(BOREAL, x, z, 190)) {
    const [u, v] = intoSite(BOREAL, x, z);
    return court(u, v) < 40 || (v > 30 && v < 176 && Math.abs(u) < 9 + Math.max(0, v - 108) * 0.12) || mereShore(LOTUS, x, z) < 1.1 || inHouse(BOREAL, u, v) || Math.hypot(u - CAVE.u, v - CAVE.v) < CAVE.r + 3;
  }
  return false;
}
const inHouse = (s: Site, u: number, v: number): boolean => HOUSES.some((h) => h.site === s && Math.abs(u - h.u) < h.d / 2 + 3 && Math.abs(v - h.v) < h.w / 2 + 3);

/** Upright blocks that stop whoever walks into them; `yaw` turns them about their middle. */
export interface Block { x: number; y: number; z: number; yaw: number; hx: number; hy: number; hz: number }
let blocks: Block[] | undefined;
export function realmBlocks(ground: (x: number, z: number) => number): readonly Block[] {
  if (blocks) return blocks;
  const out: Block[] = [];
  const put = (s: Site, u: number, v: number, y: number, hx: number, hy: number, hz: number, turn = 0) => {
    const [x, z] = outOfSite(s, u, v);
    out.push({ x, y, z, yaw: s.yaw + turn, hx, hy, hz });
  };
  for (const [s, p] of [[INFERNO, PALACE.inferno], [BOREAL, PALACE.boreal]] as const) {
    put(s, 0, 0, s.y + p.base / 2 - 0.5, p.w + 4, p.base / 2 + 0.5, p.d + 4);
    // Three broad steps.
    for (let i = 0; i < 4; i++) put(s, 0, p.d + 4 + 0.45 + i * 0.9, s.y + (p.base * (4 - i)) / 5 / 2 - 0.2, 5, (p.base * (4 - i)) / 5 / 2 + 0.2, 0.45);
    put(s, 0, 0, s.y + p.base + p.wall, p.w, p.wall, p.d);
  }
  for (const h of HOUSES) {
    const [x, z] = outOfSite(h.site, h.u, h.v);
    const y = ground(x, z);
    put(h.site, h.u, h.v, y, h.w / 2 + 0.9, 0.45, h.d / 2 + 0.9, h.turn);
    put(h.site, h.u, h.v, y + h.tall * 1.9 + 0.4, h.w / 2, h.tall * 1.9, h.d / 2, h.turn);
  }
  for (const i of ISLANDS) out.push({ x: i.x, y: i.y - 2, z: i.z, yaw: i.yaw, hx: i.r * 0.72, hy: 2, hz: i.r * 0.72 });
  for (const [s, u, v] of PILLARS) {
    const [x, z] = outOfSite(s, u, v);
    put(s, u, v, ground(x, z) + 3, 0.9, 3.4, 0.9);
  }
  for (const [s, v, w] of LANDGATES) for (const side of [-1, 1]) {
    const [x, z] = outOfSite(s, side * w, v);
    put(s, side * w, v, ground(x, z) + 3.5, 0.5, 4, 0.5);
  }
  // Walls of the cave, all around but for its mouth.
  for (let k = 0; k < 10; k++) {
    const a = ((k + 0.5) / 10) * 5.1 + 0.59;
    const [u, v] = [CAVE.u - Math.cos(a) * CAVE.r * 0.93, CAVE.v + Math.sin(a) * CAVE.r * 0.93];
    const [x, z] = outOfSite(BOREAL, u, v);
    put(BOREAL, u, v, ground(x, z) + 2.5, 0.5, 3.5, 2.5, a);
  }
  for (let i = 0; i < ROPE.n; i++) {
    const [a, b] = [ropeAt(i / ROPE.n), ropeAt((i + 1) / ROPE.n)];
    out.push({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 - 0.2, z: (a[2] + b[2]) / 2, yaw: Math.atan2(b[0] - a[0], b[2] - a[2]), hx: ROPE.hw, hy: 0.2, hz: Math.hypot(b[0] - a[0], b[2] - a[2]) / 2 + 0.1 });
  }
  // Parapets of the bridge.
  for (const side of [-1, 1]) for (let i = 0; i < 9; i++) {
    const v = SPAN.v0 + ((i + 0.5) / 9) * (SPAN.v1 - SPAN.v0);
    put(INFERNO, side * (SPAN.hw - 0.15), v, spanY(v) + 0.45, 0.2, 0.75, (SPAN.v1 - SPAN.v0) / 18);
  }
  return (blocks = out);
}
/** The deck of the bridge, as triangles. */
export function spanDeck(): { positions: Float32Array; indices: Uint32Array } {
  const [pos, idx]: [number[], number[]] = [[], []];
  const n = 20;
  for (let i = 0; i <= n; i++) {
    // Both ends dip into the ground, so that no foot catches on the first slab.
    const out = i === 0 ? -1 : i === n ? 1 : 0;
    const v = SPAN.v0 + ((Math.min(Math.max(i, 1), n - 1) - 1) / (n - 2)) * (SPAN.v1 - SPAN.v0) + out * 0.9;
    for (const u of [-SPAN.hw, SPAN.hw]) {
      const [x, z] = outOfSite(INFERNO, u, v);
      pos.push(x, spanY(v) - Math.abs(out) * 0.4, z);
    }
    if (i) idx.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}
