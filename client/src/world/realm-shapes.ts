import {
  LANDGATES, BOREAL, CAVE, HOUSES, INFERNO, ISLANDS, LOTUS, PALACE, PILLARS, ROPE, SPAN, STAIR, STREET, clamp, createRng, heightAt, intoSite, lerp, mereShore, noise, outOfSite, ropeAt, smoothstep,
  spanY, stairY, type House, type Isle, type Site,
} from '@reincarnate/shared';
import { BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, ConeGeometry, IcosahedronGeometry, Matrix4, TorusGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, brackets, paint, post, ridgeBeasts } from './shapes';

/** Everything the demons and the people of the ice built. Shapes lie on the axes of their site, `y` above its ground. */
type P3 = readonly [number, number, number];
type Shade = string | ((x: number, y: number, z: number, out: Color) => void);

/** Gives any smooth shape the colours and attributes of `paint`. */
function tinted(g: BufferGeometry, shade: Shade, roofing = 0): BufferGeometry {
  const s = g.index ? g.toNonIndexed() : g;
  s.deleteAttribute('uv');
  const p = s.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  const c = new Color();
  if (typeof shade === 'string') c.set(shade);
  for (let i = 0; i < p.count; i++) {
    if (typeof shade !== 'string') shade(p.getX(i), p.getY(i), p.getZ(i), c);
    c.toArray(col, i * 3);
  }
  return s.setAttribute('color', new BufferAttribute(col, 3)).setAttribute('aRoof', new BufferAttribute(new Float32Array(p.count).fill(roofing), 1));
}
const grid = (pos: number[], idx: number[]): BufferGeometry => {
  const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)).setIndex(idx);
  g.computeVertexNormals();
  return g;
};

/** A limb of wood, horn or stone that bends through its points and thins out from r0 to r1. */
function limb(points: readonly P3[], r0: number, r1: number, shade: Shade, sides = 6, steps = points.length * 3, knots = 0.12): BufferGeometry {
  const line = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  const { normals, binormals } = line.computeFrenetFrames(steps, false);
  const [pos, idx, c]: [number[], number[], Vector3] = [[], [], new Vector3()];
  for (let i = 0; i <= steps; i++) {
    line.getPoint(i / steps, c);
    const r = lerp(r0, r1, (i / steps) ** 0.8) * (1 + Math.sin(i * 2.3 + points[0]![0]) * knots);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const [n, b] = [normals[i]!, binormals[i]!];
      const q = r * (1 + Math.sin(k * 2.1 + i * 0.4) * knots);
      pos.push(c.x + (n.x * Math.cos(a) + b.x * Math.sin(a)) * q, c.y + (n.y * Math.cos(a) + b.y * Math.sin(a)) * q, c.z + (n.z * Math.cos(a) + b.z * Math.sin(a)) * q);
      if (i) {
        const [p, o] = [(i - 1) * sides, (k + 1) % sides];
        idx.push(p + k, p + o, p + sides + k, p + o, p + sides + o, p + sides + k);
      }
    }
  }
  return tinted(grid(pos, idx), shade);
}

interface Look { wall: string; post: string; beam: string; roof: string; ridge: string; base: string; snow: number; horn: number; pane: string }
const EVIL: Look = { wall: '#4a3436', post: '#5c332f', beam: '#2b2024', roof: '#4b3f48', ridge: '#2c2329', base: '#4d4648', snow: 0, horn: 1, pane: '#ff5a22' };
const COLD: Look = { wall: '#8a94a0', post: '#5d3a34', beam: '#2c3a48', roof: '#28496a', ridge: '#a8823c', base: '#9fb0bd', snow: 1, horn: 0.55, pane: '#ffb45a' };
const GLASS: Look = { wall: '#9fd2e6', post: '#6fb0d0', beam: '#bfe6f2', roof: '#5f9fc4', ridge: '#e4f6fb', base: '#8fc0d8', snow: 0.7, horn: 0.55, pane: '#8fe6ff' };

/**
 * A hipped roof over `w` by `d` (half sizes) that ends at `iw` by `id`, where the next storey or the ridge stands.
 * It hangs like cloth between its corners, and those sweep up.
 */
function eaves(w: number, d: number, iw: number, id: number, y: number, rise: number, lift: number, look: Look, lite = false): BufferGeometry[] {
  const [n, m] = lite ? [6, 3] : [8, 5];
  const [pos, idx]: [number[], number[]] = [[], []];
  const row = 4 * n + 1;
  const edge = (i: number, a: number, b: number): [number, number, number] => {
    const [s, k] = [Math.floor(i / n) % 4, ((i % n) / n) * 2 - 1];
    return [...([[k * a, -b], [a, k * b], [-k * a, b], [-a, -k * b]] as const)[s]!, k ** 4] as [number, number, number];
  };
  for (let j = 0; j <= m; j++) {
    const t = j / m;
    for (let i = 0; i < row; i++) {
      const [ox, oz, c] = edge(i, w, d);
      const [ix, iz] = edge(i, iw, id);
      const out = 1 + c * 0.05 * (1 - t) ** 2;
      pos.push(lerp(ox, ix, t) * out, y + rise * t ** 1.55 + c * lift * (1 - t) ** 2.4, lerp(oz, iz, t) * out);
      if (i && j) {
        const [a, b] = [(j - 1) * row + i - 1, j * row + i - 1];
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const parts = [tinted(grid(pos, idx), look.roof, 2 + look.snow * 0.9)];
  // Boards close it from below, set back a little so that the edge of the tiles shows its thickness.
  const [low, li]: [number[], number[]] = [[], []];
  for (let i = 0; i < row; i++) {
    const [ox, oz, c] = edge(i, w, d);
    const [ix, iz] = edge(i, Math.max(iw, w - 4.5), Math.max(id, d - 4.5));
    const out = 1 + c * 0.05;
    low.push(ox * out, y + c * lift, oz * out, ox * out, y - 0.3 + c * lift, oz * out, ix, y + 0.35, iz);
    if (i) for (const k of [0, 1]) li.push(i * 3 - 3 + k, i * 3 + k, i * 3 - 2 + k, i * 3 + k, i * 3 + 1 + k, i * 3 - 2 + k);
  }
  parts.push(paint(grid(low, li), look.beam));
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    const at = (t: number, up: number): P3 => {
      const out = 1 + 0.05 * (1 - t) ** 2;
      return [sx * lerp(w, iw, t) * out, y + rise * Math.max(0, t) ** 1.55 + lift * (1 - t) ** 2.4 + up, sz * lerp(d, id, t) * out];
    };
    if (!lite) parts.push(limb([at(0.95, 0.15), at(0.6, 0.14), at(0.3, 0.14), at(0.08, 0.14)], 0.16, 0.2, look.ridge, 5, 9, 0));
    // The corner runs out into a horn.
    const h = look.horn * (1 + w * 0.05);
    const [x, yy, z] = at(0.1, 0.1);
    parts.push(limb([[x, yy, z], at(-0.02, 0.15), [x + sx * 1.7 * h, yy + lift * 0.5 + 1.5 * h, z + sz * 1.7 * h], [x + sx * 1.8 * h, yy + lift * 0.5 + 3.1 * h, z + sz * 1.8 * h]], 0.28, 0.04, look.ridge, lite ? 3 : 5, lite ? 4 : 8, 0.05));
  }
  return parts;
}

/** One storey: walls with lit lattices between posts. `panes` collects what shines. */
function storey(w: number, d: number, y: number, h: number, look: Look, panes: BufferGeometry[], door = 0, lite = false): BufferGeometry[] {
  const parts = [box(w * 2, h, d * 2, 0, y + h / 2, 0, look.wall), box(w * 2 + 0.5, h * 0.09, d * 2 + 0.5, 0, y + h * 0.94, 0, look.beam), box(w * 2 + 0.3, h * 0.07, d * 2 + 0.3, 0, y + h * 0.04, 0, look.beam)];
  const bays = (len: number) => Math.max(2, Math.round((len * 2) / (lite ? 5 : 3.4)));
  for (const [len, off, turned] of [[w, d, false], [d, w, true]] as const) {
    const n = bays(len);
    for (const s of [-1, 1]) for (let i = 0; i <= n; i++) {
      const a = -len + (i / n) * 2 * len;
      const [x, z] = turned ? [s * off, a] : [a, s * off];
      if (!(door && !turned && s > 0 && Math.abs(a) < door)) parts.push(lite ? box(0.6, h, 0.6, x, y + h / 2, z, look.post) : post(Math.min(0.34, 0.14 + h * 0.03), h, x * 1.012, z * 1.012, y, look.post));
      if (i === n) continue;
      const mid = a + len / n;
      if (door && !turned && s > 0 && Math.abs(mid) < door + 0.6) continue;
      const [pw, ph] = [(len * 2) / n - 1.1, h * 0.5];
      const [px, pz] = turned ? [s * (off + 0.05), mid] : [mid, s * (off + 0.05)];
      panes.push(turned ? box(0.06, ph, pw, px, y + h * 0.52, pz, look.pane) : box(pw, ph, 0.06, px, y + h * 0.52, pz, look.pane));
      if (lite) continue;
      for (let k = 1; k < 4; k++) {
        const o = mid - pw / 2 + (k / 4) * pw;
        parts.push(turned ? box(0.12, ph, 0.09, s * (off + 0.07), y + h * 0.52, o, look.beam) : box(0.09, ph, 0.12, o, y + h * 0.52, s * (off + 0.07), look.beam));
      }
      for (const k of [-0.5, 0, 0.5]) parts.push(turned ? box(0.12, 0.09, pw, px, y + h * 0.52 + k * ph, pz, look.beam) : box(pw, 0.09, 0.12, px, y + h * 0.52 + k * ph, pz, look.beam));
    }
  }
  return parts;
}

/** Storeys on top of each other, every one with its own roof. Returns what stands and what shines. */
export function tower(look: Look, floors: readonly (readonly [w: number, d: number, h: number, over: number])[], base: number, door = 0, lite = false): { solid: BufferGeometry[]; glow: BufferGeometry[]; fine: BufferGeometry[]; top: number } {
  const [solid, glow, fine]: [BufferGeometry[], BufferGeometry[], BufferGeometry[]] = [[], [], []];
  let y = base;
  floors.forEach(([w, d, h, over], i) => {
    solid.push(...storey(w, d, y, h, look, glow, i ? 0 : door, lite));
    y += h;
    if (!lite) {
      const size = Math.min(0.62, 0.3 + h * 0.035);
      fine.push(...brackets(w, d, y - size * 1.75 - 0.1, size, 2.2, look.post, look.ridge));
      // Lanterns hang under the corners, and beasts keep watch on the ridges above.
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const [x, z, r] = [sx * (w + over * 0.8), sz * (d + over * 0.8), 0.2 + h * 0.03];
        fine.push(post(0.025, 0.8, x, z, y - 0.5, look.beam), box(r * 1.3, 0.07, r * 1.3, x, y - 0.5, z, look.beam), box(0.05, r * 1.6, 0.05, x, y - 0.5 - r * 3.3, z, look.post));
        glow.push(paint(new IcosahedronGeometry(r, 0).scale(1, 1.2, 1).translate(x, y - 0.5 - r * 1.2, z), look.pane));
        const k = floors[i + 1] ? 0.28 : 0.2;
        const rise = floors[i + 1] ? 1.1 + (w + over - floors[i + 1]![0]) * 0.28 : 1.4 + (d + over) * 0.62;
        fine.push(...ridgeBeasts([sx * (w + over * 0.35), y + rise * k + 0.1, sz * (d + over * 0.35)], [sx * (w + over * 0.72), y + 0.28 + (0.9 + w * 0.085) * 0.55, sz * (d + over * 0.72)], 3, 0.3 + w * 0.012, look.ridge));
      }
    }
    const next = floors[i + 1];
    const lift = 0.9 + w * 0.085 * (look.horn > 0.8 ? 1.5 : 1);
    if (next) {
      const rise = 1.1 + (w + over - next[0]) * 0.28;
      solid.push(...eaves(w + over, d + over, next[0], next[1], y - 0.3, rise, lift, look, lite));
      y += rise - 0.6;
    } else {
      const [iw, rise] = [Math.max(w - d, w * 0.5), 1.4 + (d + over) * 0.62];
      solid.push(...eaves(w + over, d + over, iw, 0.12, y - 0.3, rise, lift, look, lite));
      y += rise - 0.3;
      // Ridge, with a dragon's tail curling up at each end.
      solid.push(box(iw * 2 + 0.6, 0.55, 0.5, 0, y + 0.1, 0, look.ridge));
      const k = look.horn * (0.5 + iw * 0.13);
      for (const s of [-1, 1]) solid.push(limb([[s * iw * 0.96, y, 0], [s * (iw + 0.7 * k), y + 0.9 * k, 0], [s * (iw + 0.5 * k), y + 2.4 * k, 0], [s * (iw - 0.3 * k), y + 3.1 * k, 0], [s * (iw - 0.2 * k), y + 2.5 * k, 0]], 0.3 + 0.1 * k, 0.07, look.ridge, lite ? 3 : 6, lite ? 6 : 12));
    }
  });
  return { solid, glow, fine, top: y };
}
const moved = (list: readonly BufferGeometry[], m: Matrix4): BufferGeometry[] => list.map((g) => g.applyMatrix4(m));
const at = (u: number, y: number, v: number, turn = 0, size = 1): Matrix4 => new Matrix4().makeRotationY(turn).scale(new Vector3(size, size, size)).setPosition(u, y, v);
/** Height of the ground at a spot of a site, over the site's own level. */
const floorAt = (s: Site, u: number, v: number): number => heightAt(...outOfSite(s, u, v)) - s.y;

function platform(look: Look, w: number, d: number, h: number): BufferGeometry[] {
  const parts = [box(w * 2, h + 0.6, d * 2, 0, h / 2 - 0.3, 0, look.base), box(w * 2 + 0.3, 0.2, d * 2 + 0.3, 0, h - 0.1, 0, look.beam)];
  for (let i = 0; i < 4; i++) parts.push(box(10, (h * (4 - i)) / 5 + 0.4, 0.9, 0, (h * (4 - i)) / 10 - 0.2, d + 0.45 + i * 0.9, look.base));
  return parts;
}

/** The skull of something horned, far larger than an ox, that hangs over the gate. Its eyes still burn. */
function skull(glow: BufferGeometry[]): BufferGeometry[] {
  const [rows, cols] = [18, 22];
  const [pos, idx]: [number[], number[]] = [[], []];
  // Half width and depth from the crown down to the teeth.
  const line: readonly (readonly [number, number, number])[] = [[0, 0.5, 0.5], [0.08, 2.1, 1.5], [0.2, 2.9, 2.1], [0.34, 3.05, 2.2], [0.46, 2.35, 2], [0.62, 1.55, 1.9], [0.8, 1.35, 1.75], [0.93, 1.5, 1.5], [1, 0.9, 0.8]];
  const shape = (t: number): [number, number] => {
    let i = 1;
    while (i < line.length - 1 && line[i]![0] < t) i++;
    const [a, b] = [line[i - 1]!, line[i]!];
    const k = smoothstep(a[0], b[0], t);
    return [lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
  };
  const hollow = (x: number, y: number): number => Math.max(smoothstep(0.95, 0.55, Math.hypot((Math.abs(x) - 1.55) / 1.05, (y + 3.1) / 0.85)), smoothstep(1, 0.5, Math.hypot((Math.abs(x) - 0.5) / 0.4, (y + 7.1) / 1)));
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const a = (i / cols) * Math.PI * 2;
    const t = j / rows;
    const [w, d] = shape(t);
    const [x, y] = [Math.sin(a) * w * (1 - 0.12 * Math.cos(a) ** 2), -t * 9];
    const front = Math.max(0, Math.cos(a));
    const brow = 0.5 * front * smoothstep(0.16, 0.22, t) * smoothstep(0.32, 0.26, t);
    pos.push(x, y, Math.cos(a) * d + brow + t * 1.5 * front - hollow(x, y) * front * 1.25);
    if (i && j) {
      const [p, q] = [(j - 1) * (cols + 1) + i - 1, j * (cols + 1) + i - 1];
      idx.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  const [pale, dark, green, c] = [new Color('#b3ad92'), new Color('#1c1214'), new Color('#6f9c92'), new Color()];
  const bone: Shade = (x, y, _z, out) => void out.copy(pale).lerp(c.copy(green), 0.55 * smoothstep(-4.5, 0, y) + 0.25 * noise(x, y, 5)).lerp(dark, hollow(x, y) * 0.95 + 0.25 * Math.max(0, noise(x * 2.2, y * 0.7, 6)));
  const parts = [tinted(grid(pos, idx), bone)];
  const horn: Shade = (x, y, _z, out) => void out.set('#5b6b60').lerp(pale, smoothstep(3, 8, Math.abs(x)) * 0.5).multiplyScalar(0.75 + 0.25 * Math.sin(y * 3.4 + Math.abs(x) * 2.6));
  for (const s of [-1, 1]) {
    parts.push(limb([[s * 1.9, -1.4, 0], [s * 4.2, -0.9, 0.2], [s * 6.7, 0.6, 0.6], [s * 7.6, 3.6, 0.9], [s * 6.2, 6.6, 1.2]], 1.05, 0.08, horn, 9, 20, 0.05));
    parts.push(limb([[s * 2.5, -2.3, 0.4], [s * 4, -3.3, 1.1], [s * 4.7, -5, 1.6]], 0.45, 0.05, horn, 7, 9, 0.05));
    glow.push(paint(new IcosahedronGeometry(0.34, 1).translate(s * 1.5, -3.15, 1.7), '#ff3a12'));
    for (let k = 0; k < 4; k++) parts.push(tinted(new ConeGeometry(0.17, 0.9 + (k % 2) * 0.5, 5).rotateX(Math.PI).translate(s * (0.25 + k * 0.33), -9.2 + k * 0.12, 2.6 - k * 0.35), '#a39c82'));
  }
  return parts;
}

/** A small skull, one of many caught in the roots. */
const relict = (x: number, y: number, z: number, s: number): BufferGeometry[] => [
  tinted(new IcosahedronGeometry(s, 2).scale(0.82, 1, 0.9).translate(x, y, z), '#8d866f'), tinted(new IcosahedronGeometry(s * 0.6, 1).scale(0.8, 0.9, 0.9).translate(x, y - s * 0.85, z + s * 0.25), '#837c66'),
  ...[-1, 1].map((k) => tinted(new IcosahedronGeometry(s * 0.27, 1).translate(x + k * s * 0.33, y - s * 0.08, z + s * 0.75), '#140d0e')),
];

const BARK: Shade = (x, y, z, out) => void out.set('#3d3032').lerp(new Color('#7a6253'), clamp(0.35 + noise(x * 0.7, z * 0.7 + y * 0.5, 9) * 0.9, 0, 1));
/** Roots as thick as trees that grew around the gate and hold the skull. */
function roots(): BufferGeometry[] {
  const rng = createRng(4107);
  const parts: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    for (let k = 0; k < 13; k++) {
      const foot = 4.1 + rng() * 9 + k * 0.1;
      const top = 1.5 + rng() * 7;
      const bulge = 3.6 + rng() * 3.2;
      const z = 0.5 + rng() * 2.2;
      parts.push(limb([[s * (foot + 0.8), -2, z + 1.4 + rng()], [s * foot, 0.2, z + 1], [s * (bulge + foot * 0.25), 3.5 + rng() * 2, z], [s * (bulge + foot * 0.42 + rng()), 7.5 + rng() * 2, z + 0.5], [s * top, 11 + rng() * 3, z - 0.3]], 0.75 + rng() * 0.45, 0.16, BARK, 6, 13, 0.14));
    }
    // Branches that claw outwards over the wall.
    for (let k = 0; k < 8; k++) {
      const y = 6 + rng() * 6;
      const x = 6 + rng() * 3;
      const far = 3 + rng() * 6;
      parts.push(limb([[s * x, y, 1.6], [s * (x + far * 0.5), y + 1.2 + rng() * 2, 2.2], [s * (x + far * 0.8), y + rng() * 2.5, 1.6], [s * (x + far), y + 2 + rng() * 3, 2]], 0.42, 0.04, BARK, 5, 10, 0.16));
    }
  }
  for (const [x, y, r] of [[-7.5, 9.6, 0.75], [7.9, 10.4, 0.8], [-5.2, 12.6, 0.6], [5.6, 7.2, 0.6], [-9.8, 6, 0.65], [10.4, 7.4, 0.55]] as const) parts.push(...relict(x, y, 3.3, r));
  return parts;
}

/** Dead tree with a twisted trunk, and crows in it. */
function twisted(seed: number, size: number): BufferGeometry[] {
  const rng = createRng(seed);
  const parts: BufferGeometry[] = [];
  const turn = rng() * 6;
  const spine: P3[] = [0, 1, 2, 3, 4].map((i) => [Math.cos(turn + i * 1.3) * i * 0.42 * size, (i * 1.9 - 0.5) * size, Math.sin(turn + i * 1.3) * i * 0.42 * size]);
  parts.push(limb(spine, 0.62 * size, 0.16 * size, '#2c2427', 7, 14, 0.16));
  for (let k = 0; k < 5; k++) parts.push(limb([[0, 0.5 * size, 0], [Math.cos(k * 1.26) * 1.1 * size, 0.1 * size, Math.sin(k * 1.26) * 1.1 * size], [Math.cos(k * 1.26 + 0.4) * 2.2 * size, -0.5 * size, Math.sin(k * 1.26 + 0.4) * 2.2 * size]], 0.34 * size, 0.08 * size, '#2c2427', 5, 7, 0.14));
  for (let k = 0; k < 7; k++) {
    const from = spine[2 + (k % 3)]!;
    const a = turn + k * 2.4;
    const len = (1.6 + rng() * 2) * size;
    const mid: P3 = [from[0] + Math.cos(a) * len * 0.6, from[1] + (0.2 + rng() * 0.6) * size, from[2] + Math.sin(a) * len * 0.6];
    const tip: P3 = [from[0] + Math.cos(a + 0.5) * len, from[1] + (0.9 + rng() * 1.4) * size, from[2] + Math.sin(a + 0.5) * len];
    parts.push(limb([from, mid, tip], 0.2 * size, 0.025 * size, '#2c2427', 5, 7, 0.14));
    parts.push(limb([mid, [mid[0] + Math.cos(a - 0.9) * len * 0.4, mid[1] + 0.7 * size, mid[2] + Math.sin(a - 0.9) * len * 0.4]], 0.1 * size, 0.015 * size, '#2c2427', 4, 4, 0.1));
    if (k % 3 === 0) parts.push(tinted(new IcosahedronGeometry(0.17, 1).scale(0.8, 1, 1.5).rotateX(-0.6).translate(mid[0], mid[1] + 0.3, mid[2]), '#0c0b10'), tinted(new IcosahedronGeometry(0.1, 1).translate(mid[0], mid[1] + 0.5, mid[2] + 0.17), '#0c0b10'), tinted(new ConeGeometry(0.035, 0.16, 4).rotateX(1.6).translate(mid[0], mid[1] + 0.49, mid[2] + 0.3), '#2a2620'));
  }
  return parts;
}

/** A dragon of stone winding up a pillar. */
function dragonPillar(stone: string, scales: string): BufferGeometry[] {
  const parts = [box(2, 3.7, 2, 0, -1.4, 0, stone), box(1.6, 0.5, 1.6, 0, 0.65, 0, stone), post(0.52, 5.6, 0, 0, 0.8, stone), box(1.5, 0.45, 1.5, 0, 6.5, 0, stone)];
  const coil: P3[] = [];
  for (let i = 0; i <= 15; i++) {
    const [t, a] = [i / 15, i * 0.95];
    const r = 0.72 + Math.sin(t * Math.PI) * 0.1;
    coil.push([Math.cos(a) * r, 0.9 + t * 5.4, Math.sin(a) * r]);
  }
  const [hx, hy, hz] = coil[15]!;
  const n = Math.hypot(hx, hz);
  const [dx, dz] = [hx / n, hz / n];
  coil.push([hx + dx * 0.55, hy + 0.45, hz + dz * 0.55]);
  parts.push(limb(coil, 0.1, 0.27, scales, 6, 60, 0.07));
  const head = new Matrix4().makeRotationY(Math.atan2(dx, dz)).setPosition(hx + dx * 0.95, hy + 0.5, hz + dz * 0.95);
  parts.push(...moved([
    tinted(new IcosahedronGeometry(0.36, 1).scale(0.9, 0.8, 1.1), scales), tinted(new IcosahedronGeometry(0.25, 1).scale(0.85, 0.55, 1.6).translate(0, 0.02, 0.42), scales), tinted(new IcosahedronGeometry(0.2, 1).scale(0.8, 0.4, 1.5).translate(0, -0.24, 0.34), scales),
    ...[-1, 1].flatMap((s) => [limb([[s * 0.16, 0.2, -0.1], [s * 0.34, 0.55, -0.45], [s * 0.28, 0.95, -0.75]], 0.07, 0.015, stone, 5, 6), limb([[s * 0.16, 0, 0.7], [s * 0.5, 0.1, 0.9], [s * 0.72, -0.25, 0.75]], 0.03, 0.008, stone, 4, 6)]),
  ], head));
  return parts;
}

/** Gate over a way: two posts, two beams, a roof. */
function arch(look: Look, w: number, glow: BufferGeometry[]): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    parts.push(box(1.3, 4.4, 1.3, s * w, -1.3, 0, look.base), post(0.42, 8, s * w, 0, 0, look.post));
    parts.push(post(0.04, 1, s * (w - 1.5), 0, 5.2, look.beam));
    glow.push(paint(new IcosahedronGeometry(0.42, 1).scale(1, 1.25, 1).translate(s * (w - 1.5), 4.8, 0), look.pane));
  }
  parts.push(box(w * 2 + 2.4, 0.55, 0.6, 0, 6.4, 0, look.post), box(w * 2 + 3, 0.6, 0.7, 0, 8, 0, look.beam), box(w * 0.9, 1.05, 0.2, 0, 7.2, 0.1, look.ridge), ...eaves(w + 2.4, 2.1, w + 0.2, 0.1, 8.3, 1.7, 1.1, look));
  return parts;
}

/** A tall pole with a long banner on it, which the wind has frayed. */
function banner(look: Look, cloth: string, sign: string, seed: number): BufferGeometry[] {
  const [pos, idx]: [number[], number[]] = [[], []];
  const n = 9;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= 2; i++) {
    const t = j / n;
    const ragged = j === n ? [0.1, -0.35, 0.25][i]! : 0;
    pos.push(0.16 + i * 0.5, 6.6 - t * 4.3 + ragged, Math.sin(t * 5 + seed + i * 0.5) * 0.16 * t);
    if (i && j) {
      const [a, b] = [(j - 1) * 3 + i - 1, j * 3 + i - 1];
      idx.push(a, b, a + 1, a + 1, b, b + 1, a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const sheet = tinted(grid(pos, idx), (x, y, _z, out) => void out.set(Math.abs(x - 0.66) < 0.34 && ((y * 1.3) % 1 + 1) % 1 < 0.42 && y > 3.2 ? sign : cloth));
  return [post(0.09, 8, 0, 0, -0.8, look.post), box(0.6, 0.5, 0.6, 0, 0.05, 0, look.base), box(1.5, 0.1, 0.1, 0.6, 6.66, 0, look.ridge), tinted(new ConeGeometry(0.14, 0.5, 6).translate(0, 7.4, 0), look.ridge), sheet];
}

function house(h: House, look: Look, glow: BufferGeometry[], fine: BufferGeometry[]): BufferGeometry[] {
  const [w, d] = [h.w / 2, h.d / 2];
  const built = tower(look, h.tall > 1 ? [[w, d, 3.6, 1.7], [w * 0.7, d * 0.7, 2.9, 1.5]] : [[w, d, 3.6, 1.7]], 0.45, 0.95);
  const parts = [box(h.w + 1.8, 1.2, h.d + 1.8, 0, -0.15, 0, look.base), box(1.8, 0.24, 0.8, 0, 0.1, d + 1.25, look.base), box(1.9, 2.6, 0.16, 0, 1.75, d + 0.04, look.beam), box(0.08, 2.5, 0.2, 0, 1.75, d + 0.05, look.ridge), ...built.solid];
  for (const s of [-1, 1]) built.glow.push(paint(new IcosahedronGeometry(0.24, 1).scale(1, 1.25, 1).translate(s * 1.7, 2.9, d + 1), look.pane));
  const m = at(h.u, floorAt(h.site, h.u, h.v), h.v, h.turn);
  glow.push(...moved(built.glow, m));
  fine.push(...moved(built.fine, m));
  return moved(parts, m);
}

/** A shard of crystal standing at an angle. */
const crystal = (x: number, y: number, z: number, r: number, h: number, lean: number, turn: number, hex: string): BufferGeometry => {
  const g = new ConeGeometry(r, h, 6, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setXYZ(i, p.getX(i) * 0.75, p.getY(i), p.getZ(i) * 0.75);
  return paint(g.translate(0, h * 0.42, 0).rotateZ(lean).rotateY(turn).translate(x, y, z), hex);
};
function cluster(u: number, y: number, v: number, size: number, hexes: readonly string[], seed: number): BufferGeometry[] {
  const rng = createRng(seed);
  return Array.from({ length: 6 }, (_, i) => crystal(u + Math.cos(i * 1.1) * size * 0.5 * Number(i > 0), y - 0.3, v + Math.sin(i * 1.1) * size * 0.5 * Number(i > 0), size * (0.2 + rng() * 0.16), size * (i ? 0.8 + rng() * 1.3 : 2.5), i ? 0.3 + rng() * 0.45 : 0.06, -i * 1.1, hexes[i % hexes.length]!));
}
/** A circle of power drawn on the ground: rings, rays and signs that nobody reads any more. */
function formation(u: number, y: number, v: number, r: number, hex: string, points: number): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  for (const [k, w] of [[1, 0.1], [0.9, 0.05], [0.56, 0.08], [0.2, 0.06]] as const) parts.push(paint(new TorusGeometry(r * k, w, 3, 56).rotateX(Math.PI / 2).scale(1, 0.25, 1), hex));
  for (let i = 0; i < points; i++) {
    const [a, b] = [(i / points) * 6.2832, ((i + Math.floor(points / 2)) / points) * 6.2832];
    const [x0, z0, x1, z1] = [Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9, Math.cos(b) * r * 0.9, Math.sin(b) * r * 0.9];
    parts.push(paint(new BoxGeometry(Math.hypot(x1 - x0, z1 - z0), 0.03, 0.09).rotateY(-Math.atan2(z1 - z0, x1 - x0)).translate((x0 + x1) / 2, 0, (z0 + z1) / 2), hex));
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * 6.2832;
    const sign = [0, 1, 2].filter((k) => (i * 7 + k * 5) % 4).map((k) => paint(new BoxGeometry(k % 2 ? 0.08 : 0.36, 0.03, k % 2 ? 0.4 : 0.08).translate(0, 0, (k - 1) * 0.16), hex));
    parts.push(...moved(sign, new Matrix4().makeRotationY(-a).setPosition(Math.cos(a) * r * 0.95, 0, Math.sin(a) * r * 0.95)));
  }
  return moved(parts, new Matrix4().setPosition(u, y + 0.07, v));
}
/** Posts and rails along a line; `y` gives the height of its foot. */
function railing(line: readonly (readonly [number, number])[], y: (u: number, v: number) => number, hex: string, cap: string): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  line.forEach(([u, v], i) => {
    const h = y(u, v);
    parts.push(box(0.34, 1.35, 0.34, u, h + 0.55, v, hex), box(0.42, 0.2, 0.42, u, h + 1.3, v, cap));
    const next = line[i + 1];
    if (!next) return;
    const h1 = y(...next);
    const [du, dv, dy] = [next[0] - u, next[1] - v, h1 - h];
    const flat = Math.hypot(du, dv);
    for (const [up, t, w] of [[0.95, 0.16, 0.22], [0.42, 0.5, 0.1]] as const) {
      parts.push(paint(new BoxGeometry(w, t, Math.hypot(flat, dy)).rotateX(-Math.atan2(dy, flat)).rotateY(Math.atan2(du, dv)).translate(u + du / 2, h + dy / 2 + up, v + dv / 2), up > 0.9 ? cap : hex));
    }
  });
  return parts;
}

/** The underside of an island that was torn out of the ground, and the soil on top. */
function torn(r: number, top: string, rock: string, seed: number): BufferGeometry {
  const [rows, cols] = [12, 22];
  const [pos, idx]: [number[], number[]] = [[], []];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const a = ((i % cols) / cols) * Math.PI * 2;
    const t = j / rows;
    const edge = 1 + 0.14 * Math.sin(a * 3 + seed) + 0.08 * Math.sin(a * 7 + seed * 2);
    const wild = 1 + 0.55 * noise(Math.cos(a) * 2.2 + seed, Math.sin(a) * 2.2 + t * 6, seed) + 0.3 * noise(Math.cos(a) * 6, Math.sin(a) * 6 + t * 9, seed);
    const k = t < 0.2 ? (t / 0.2) ** 0.7 : (1 - (t - 0.2) / 0.8) ** 0.85 * wild;
    const y = t < 0.2 ? -0.02 - 0.05 * (t / 0.2) ** 3 : -0.07 - ((t - 0.2) / 0.8) * (0.75 + 0.3 * Math.sin(a * 2 + seed) + 0.25 * Math.sin(a * 5 + seed * 3));
    pos.push(Math.cos(a) * r * k * edge, y * r + (t === 0 ? 0.3 : 0), Math.sin(a) * r * k * edge);
    if (i && j) {
      const [p, q] = [(j - 1) * (cols + 1) + i - 1, j * (cols + 1) + i - 1];
      idx.push(p, p + 1, q, p + 1, q + 1, q);
    }
  }
  const [soil, stone] = [new Color(top), new Color(rock)];
  return paintBy(grid(pos, idx), (_x, y, _z, out) => void out.copy(stone).multiplyScalar(0.8 + 0.35 * noise(y * 0.7, seed, 3)).lerp(soil, smoothstep(-0.12, -0.06, y / r)));
}
/** Flat faces, each in the colour of its middle. */
function paintBy(g: BufferGeometry, shade: Shade): BufferGeometry {
  const s = g.toNonIndexed();
  s.computeVertexNormals();
  return tinted(s, shade);
}

const PINES = (r: number, n: number, seed: number, hex: string, snow: string): BufferGeometry[] => {
  const rng = createRng(seed);
  return Array.from({ length: n }, () => {
    const [a, d, s] = [rng() * 6.283, r * (0.72 + rng() * 0.16), 0.8 + rng() * 0.8];
    return [0, 1, 2].map((k) => tinted(new ConeGeometry((1.35 - k * 0.36) * s, 2 * s, 7).translate(Math.cos(a) * d, (1.3 + k * 1.15) * s, Math.sin(a) * d), (_x, y, _z, out) => void out.set(hex).lerp(new Color(snow), smoothstep((0.9 + k * 1.15) * s, (2.2 + k * 1.15) * s, y) * 0.8)));
  }).flat();
};
function island(site: Site, i: Isle, k: number, look: Look, glow: BufferGeometry[]): BufferGeometry[] {
  const evil = site === INFERNO;
  const size = i.r / 30;
  const built = tower(look, i.r > 18 ? [[14, 9, 7, 3.4], [10, 6.6, 5, 2.8], [6.2, 4.4, 4.4, 2.5]] : [[7, 7, 6, 2.6], [5, 5, 5, 2.4], [3.3, 3.3, 4.2, 2.2]], 1.2, 0, true);
  const m = at(0, 0.2, -2, 0, size);
  const parts = [torn(i.r, evil ? '#40383b' : '#dde8f1', evil ? '#3a2c30' : '#7fa0b6', k + 2), ...moved([box(34, 1.8, 24, 0, 0.3, 0, look.base), ...built.solid], m)];
  glow.push(...moved(built.glow, m));
  if (evil) {
    // Chains that once held it to the ground.
    for (let c = 0; c < 3; c++) for (let j = 0; j < 7; j++) {
      const a = c * 2.1 + k;
      parts.push(...moved([tinted(new TorusGeometry(0.9, 0.24, 4, 8).scale(0.7, 1.2, 1).rotateY((j % 2) * 1.57), '#2a2326')], at(Math.cos(a) * i.r * 0.62, -i.r * 0.5 - j * 1.75, Math.sin(a) * i.r * 0.62)));
    }
    glow.push(...moved(cluster(0, -i.r * 0.72, 0, i.r * 0.16, ['#ff2a1a', '#c01030'], 40 + k), new Matrix4().makeRotationX(Math.PI).setPosition(0, -i.r * 1.46, 0)));
  } else parts.push(...PINES(i.r, 9, 60 + k, '#35525a', '#e6eff5'));
  const [u, v] = intoSite(site, i.x, i.z);
  const place = at(u, i.y - site.y, v, i.yaw - site.yaw);
  glow.push(...moved(glow.splice(glow.length - built.glow.length - (evil ? 6 : 0)), place));
  return moved(parts, place);
}

export interface Built { /** The palace and what stands around it. */ near: BufferGeometry; /** Houses, statues, gates and ways. */ town: BufferGeometry; /** Carving that only shows from close by. */ fine: BufferGeometry; /** Islands in the sky. */ sky: BufferGeometry; glow: BufferGeometry; skyGlow: BufferGeometry; crystal: BufferGeometry }

export function buildInferno(): Built {
  const site = INFERNO;
  const { w, d, base } = PALACE.inferno;
  const glow: BufferGeometry[] = [];
  const fine: BufferGeometry[] = [];
  const keep = tower(EVIL, [[w, d, 9, 4.6], [15.5, 10.2, 5.6, 3.9], [10.6, 7.2, 5, 3.4], [6.2, 4.6, 4.4, 3]], base, 6);
  glow.push(...keep.glow);
  fine.push(...keep.fine);
  const near = [...platform(EVIL, w + 4, d + 4, base), ...keep.solid];
  // The gate stands open, and it is red inside.
  const shine = new BoxGeometry(5.6, 7, 0.1).translate(0, base + 3.5, d + 0.12).toNonIndexed();
  glow.push(tinted(shine, (_x, y, _z, out) => void out.set('#ff5526').lerp(new Color('#a80f0c'), smoothstep(base, base + 7, y))));
  for (const s of [-1, 1]) near.push(box(0.9, 8, 1.1, s * 3.2, base + 4, d + 0.4, EVIL.beam));
  near.push(box(7.6, 1, 1.2, 0, base + 7.5, d + 0.4, EVIL.beam));
  const eyes: BufferGeometry[] = [];
  near.push(...moved(skull(eyes), at(0, base + 16.6, d + 5)), ...moved(roots(), at(0, base, d + 1.6)));
  glow.push(...moved(eyes, at(0, base + 16.6, d + 5)));
  for (const s of [-1, 1]) for (const v of [-9, 9]) {
    // Braziers at the corners of the platform.
    near.push(post(0.5, 1.6, s * (w + 2.8), v * 1.7, base, EVIL.base), tinted(new ConeGeometry(1, 0.9, 8).rotateX(Math.PI).translate(s * (w + 2.8), base + 2, v * 1.7), '#2b2326'));
    glow.push(paint(new IcosahedronGeometry(0.62, 1).scale(1, 1.3, 1).translate(s * (w + 2.8), base + 2.7, v * 1.7), '#ff7a28'));
  }
  glow.push(...formation(0, 0, 33, 7.6, '#ff2f1c', 7));

  const town: BufferGeometry[] = [];
  for (const h of HOUSES) if (h.site === site) town.push(...house(h, EVIL, glow, fine));
  for (const [s, u, v] of PILLARS) if (s === site) town.push(...moved(dragonPillar('#4d4547', '#6b3a34'), at(u, floorAt(site, u, v), v, u > 0 ? -1.57 : 1.57)));
  for (const [s, v, half] of LANDGATES) if (s === site) {
    const lamps: BufferGeometry[] = [];
    const m = at(0, floorAt(site, 0, v), v);
    town.push(...moved(arch(EVIL, half, lamps), m));
    glow.push(...moved(lamps, m));
  }
  // The bridge: slabs over a hanging arch, worn parapets.
  const rng = createRng(881);
  for (let i = 0; i < 18; i++) {
    const v = lerp(SPAN.v0, SPAN.v1, (i + 0.5) / 18);
    const y = spanY(v) - site.y;
    const slope = (spanY(v + 0.5) - spanY(v - 0.5));
    town.push(paint(new BoxGeometry(SPAN.hw * 2 + 0.3, 0.9, 1.62).rotateX(-Math.atan(slope)).translate((rng() - 0.5) * 0.14, y - 0.47, v), i % 3 ? '#4d4648' : '#443d41'));
    const under = 1.2 + ((v - 56.5) / 13.5) ** 2 * 7;
    town.push(box(SPAN.hw * 1.5, under, 1.5, 0, y - 0.8 - under / 2, v, '#3a3236'));
  }
  const edge = Array.from({ length: 10 }, (_, i) => lerp(SPAN.v0, SPAN.v1, i / 9));
  for (const s of [-1, 1]) town.push(...railing(edge.map((v) => [s * (SPAN.hw - 0.05), v] as const), (_u, v) => spanY(v) - site.y, '#4a4245', '#37302f'));
  // Flagstones of the street; many are gone.
  for (let v = SPAN.v1 + 1; v < STREET.end; v += 2.1) for (let u = -3.15; u < 4; u += 2.1) {
    if (rng() < 0.16 + smoothstep(128, 152, v) * 0.5) continue;
    town.push(...moved([box(1.9 + rng() * 0.15, 0.22, 1.9 + rng() * 0.15, 0, 0, 0, rng() < 0.5 ? '#524a4c' : '#474044')], at(u, STREET.y - site.y + 0.01 + rng() * 0.05, v, (rng() - 0.5) * 0.1)));
  }
  for (const [u, v, s, k] of [[-10.5, 139, 1.35, 1], [11.5, 143, 1.1, 2], [-30, 90, 1.2, 3], [29, 128, 1.3, 4], [-38, 118, 1.5, 5], [-15, 36, 0.9, 6], [31, 74, 1, 7]] as const) town.push(...moved(twisted(300 + k, s), at(u, floorAt(site, u, v), v)));
  // Banners of the clans along the street and before the palace.
  for (const [u, v] of [[-6.2, 88], [6.2, 88], [-6.2, 124], [6.2, 124], [-17, 21.5], [17, 21.5], [-9.5, 21.5], [9.5, 21.5]] as const) town.push(...moved(banner(EVIL, '#7c1a1c', '#1d1216', u + v), at(u, floorAt(site, u, v), v, u > 0 ? 0 : Math.PI)));
  // Ruins: broken columns and walls where a school once stood.
  for (let k = 0; k < 15; k++) {
    const [u, v] = [32 + (k % 5) * 4.6, 134 + Math.floor(k / 5) * 6];
    const tall = 0.8 + rng() ** 2 * 5;
    const y = floorAt(site, u, v);
    town.push(box(1.3, 0.8, 1.3, u, y + 0.2, v, '#4b4446'), post(0.42, tall, u, v, y, '#5a5052'));
    if (rng() < 0.4) town.push(...moved([post(0.4, 3.4, 0, 0, 0, '#564c4e').rotateZ(1.52)], at(u + 2, y + 0.45, v + 1.6, rng() * 6)));
  }
  const shards: BufferGeometry[] = [];
  for (const [u, v, s, k] of [[-21, 30, 1.5, 1], [22, 28, 1.2, 2], [-12, 76, 1, 3], [12.5, 92.5, 0.9, 4], [-25, 108, 1.4, 5], [27, 121, 1.3, 6], [-88, 92, 2.4, 7], [-70, 131, 2, 8], [-34, 133, 1.5, 9], [12, 134, 0.9, 10], [-39, 80, 2, 11], [44, 70, 2.1, 12]] as const) {
    shards.push(...cluster(u, floorAt(site, u, v), v, s, ['#e01a2c', '#ff4a2a', '#8a1038'], k * 13));
  }
  const skyGlow: BufferGeometry[] = [];
  const sky = ISLANDS.flatMap((i, k) => (i.site === site ? island(site, i, k, EVIL, skyGlow) : []));
  return { near: mergeGeometries(near), town: mergeGeometries(town), fine: mergeGeometries(fine), sky: mergeGeometries(sky), glow: mergeGeometries(glow), skyGlow: mergeGeometries(skyGlow), crystal: mergeGeometries(shards) };
}

/** Ice that ran down a slope and froze: folds hanging from `v0` to `v1`. */
function frozenFall(u: number, half: number, v0: number, v1: number): BufferGeometry {
  const [pos, idx, n, m]: [number[], number[], number, number] = [[], [], 14, 26];
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
    const [s, v] = [(i / n) * 2 - 1, lerp(v0, v1, j / m)];
    const x = u + s * half * (0.75 + 0.45 * (j / m)) + Math.sin(j * 0.6) * 0.5;
    const y = floorAt(BOREAL, x, v);
    const fold = Math.abs(Math.sin(i * 1.9 + Math.sin(j * 0.25) * 0.7));
    pos.push(x, y + (0.25 + fold * 1.1 + 0.5 * noise(i * 1.3, j * 0.35, 8)) * (1 - s ** 6) - s ** 6 * 0.6 - (j === 0 ? 0.5 : 0), v);
    if (i && j) {
      const [p, q] = [(j - 1) * (n + 1) + i - 1, j * (n + 1) + i - 1];
      idx.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  return tinted(grid(pos, idx), (x, y, z, out) => void out.set('#2c93cb').lerp(new Color('#9fdcf6'), clamp(0.35 + noise(x * 0.6, z * 0.16 + y * 0.1, 4) * 0.8, 0, 1)));
}

function cave(glow: BufferGeometry[]): BufferGeometry[] {
  const [pos, idx, rows, cols]: [number[], number[], number, number] = [[], [], 9, 30];
  const r = CAVE.r;
  for (const skin of [0, 1]) for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    // All around but for the mouth, which the roof still spans.
    const e = (j / rows) * 1.5708;
    const gap = 0.59 * smoothstep(1.15, 0.35, e);
    const a = lerp(gap, Math.PI * 2 - gap, i / cols);
    const k = (1 - skin * 0.1) * (1 + 0.16 * noise(Math.cos(a) * 2.4, Math.sin(a) * 2.4 + e * 2, 12));
    pos.push(-Math.cos(a) * Math.cos(e) * r * k, Math.sin(e) * r * 0.78 * k - 0.6, Math.sin(a) * Math.cos(e) * r * k);
    if (i && j) {
      const o = skin * (rows + 1) * (cols + 1);
      const [p, q] = [o + (j - 1) * (cols + 1) + i - 1, o + j * (cols + 1) + i - 1];
      if (skin) idx.push(p, q, p + 1, p + 1, q, q + 1);
      else idx.push(p, p + 1, q, p + 1, q + 1, q);
    }
  }
  const parts = [paintBy(grid(pos, idx), (x, y, z, out) => void out.set('#3f93bd').lerp(new Color('#d6f2fc'), clamp(0.4 + noise(x * 0.5, z * 0.5 + y * 0.4, 14) * 0.9, 0, 1)))];
  for (let k = 0; k < 9; k++) {
    const a = 0.9 + (k / 8) * 4.5;
    (k % 2 ? glow : parts).push(...cluster(-Math.cos(a) * r * 0.72, -0.3, Math.sin(a) * r * 0.72, 0.7 + (k % 3) * 0.35, ['#4fc4f0', '#8fe0f5', '#2f8fd0'], 200 + k));
  }
  for (let k = 0; k < 12; k++) parts.push(paint(new ConeGeometry(0.2, 1 + (k % 4) * 0.5, 5).rotateX(Math.PI).translate(Math.cos(k * 2.4) * (1 + k * 0.42), r * 0.66 - k * 0.14, Math.sin(k * 2.4) * (1 + k * 0.42)), '#bfeaf8'));
  return parts;
}

/** Small flowers that shine by themselves, in drifts beside the pond and the stair. */
function flowers(): BufferGeometry[] {
  const rng = createRng(5501);
  const parts: BufferGeometry[] = [];
  const leaf = (x: number, y: number, z: number, s: number, hex: string) => {
    const [pos, idx]: [number[], number[]] = [[0, 0.5 * s, 0], []];
    for (let k = 0; k < 10; k++) {
      const [a, r] = [(k / 10) * 6.2832, k % 2 ? 0.1 : 0.34];
      pos.push(Math.cos(a) * r * s, (k % 2 ? 0.5 : 0.62) * s, Math.sin(a) * r * s);
      idx.push(0, ((k + 1) % 10) + 1, k + 1);
    }
    pos.push(-0.02 * s, 0, 0, 0.02 * s, 0, 0, 0, 0.5 * s, 0.01);
    idx.push(11, 12, 13);
    parts.push(paint(grid(pos, idx).translate(x, y, z), hex));
  };
  for (let i = 0; i < 260; i++) {
    const k = i % 5;
    const a = rng() * 6.283;
    const spot = k < 3 ? [LOTUS.u + Math.cos(a) * LOTUS.ru * (1.25 + rng() * 0.5), LOTUS.v + Math.sin(a) * LOTUS.rv * (1.25 + rng() * 0.5)] : [(rng() < 0.5 ? -1 : 1) * (7.2 + rng() ** 2 * 7), 96 + rng() * 52];
    const [u, v] = spot as [number, number];
    const [x, z] = outOfSite(BOREAL, u, v);
    if (mereShore(LOTUS, x, z) < 1.06 || Math.hypot(u - CAVE.u, v - CAVE.v) < CAVE.r + 1 || heightAt(x, z) < -2.7) continue;
    leaf(u, floorAt(BOREAL, u, v), v, 0.26 + rng() * 0.3, rng() < 0.7 ? '#4fc8ff' : '#9fe9ff');
  }
  return parts;
}

export function buildBoreal(): Built {
  const site = BOREAL;
  const { w, d, base } = PALACE.boreal;
  const fine: BufferGeometry[] = [];
  const keep = tower(COLD, [[w, d, 5.8, 3.8], [11.6, 8.2, 4.8, 3.2], [8.4, 6, 4.4, 2.8], [5.4, 4, 4, 2.6]], base, 2);
  const glow = [...keep.glow];
  fine.push(...keep.fine);
  const near = [...platform(COLD, w + 4, d + 4, base), ...keep.solid, box(3.4, 4.4, 0.2, 0, base + 2.2, d + 0.06, '#3a2a2a'), box(0.1, 4.3, 0.26, 0, base + 2.2, d + 0.07, COLD.ridge), box(4.4, 0.5, 0.6, 0, base + 4.6, d + 0.2, COLD.ridge)];
  for (const s of [-1, 1]) glow.push(paint(new IcosahedronGeometry(0.45, 1).scale(1, 1.25, 1).translate(s * 2.8, base + 3.8, d + 2), COLD.pane));
  // A balustrade follows the edge of the terrace and both sides of the stair.
  const rim: [number, number][] = [];
  for (let i = 0; i <= 52; i++) {
    const a = 0.17 + (i / 52) * (Math.PI * 2 - 0.34);
    const [s, c] = [Math.sin(a), Math.cos(a)];
    const r = 33.5 / (s ** 4 + c ** 4) ** 0.25;
    rim.push([s * r, c * r]);
  }
  near.push(...railing(rim, (u, v) => floorAt(site, u, v), '#7f909c', '#dbe5ec'));
  for (const s of [-1, 1]) near.push(...railing(Array.from({ length: 24 }, (_, i) => [s * STAIR.hw, lerp(STAIR.v0 + 1, STAIR.v1, i / 23)] as const), (_u, v) => stairY(v) - site.y, '#7f909c', '#dbe5ec'));
  const steps = 104;
  for (let i = 0; i < steps; i++) {
    const v = lerp(STAIR.v0, STAIR.v1, (i + 0.5) / steps);
    near.push(box(STAIR.hw * 2, 0.8, (STAIR.v1 - STAIR.v0) / steps + 0.06, 0, stairY(v) - site.y - 0.36, v, i % 13 === 0 ? '#8d9ba6' : '#b9c7d1'));
  }
  glow.push(...formation(0, 0, 26, 5.6, '#3fd0ff', 8));

  const town: BufferGeometry[] = [];
  for (const h of HOUSES) if (h.site === site) near.push(...house(h, COLD, glow, fine));
  for (const [s, u, v] of PILLARS) if (s === site) town.push(...moved(dragonPillar('#93a5b2', '#b08c46'), at(u, floorAt(site, u, v), v, u > 0 ? -1.57 : 1.57)));
  for (const [s, v, half] of LANDGATES) if (s === site) {
    const lamps: BufferGeometry[] = [];
    const m = at(0, floorAt(site, 0, v), v);
    town.push(...moved(arch(COLD, half, lamps), m));
    glow.push(...moved(lamps, m));
  }
  for (const [u, v] of [[-7.4, 112], [7.4, 112], [-7.4, 134], [7.4, 134], [-13, 21], [13, 21]] as const) town.push(...moved(banner(COLD, '#2f6c9a', '#e6eef4', u + v), at(u, floorAt(site, u, v), v, u > 0 ? 0 : Math.PI)));
  glow.push(...flowers());
  const lit: BufferGeometry[] = [];
  const hollow = at(CAVE.u, floorAt(site, CAVE.u, CAVE.v), CAVE.v);
  const ice = [frozenFall(-20, 6.5, 37, 88), frozenFall(21, 5, 37, 82), ...moved(cave(lit), hollow)];
  glow.push(...moved(lit, hollow));
  for (const [u, v, s, k] of [[-12, 92, 1.4, 1], [13, 90, 1.7, 2], [-46, 112, 2.2, 3], [-49, 128, 2.9, 4], [22, 132, 1.6, 5], [48, 124, 2.4, 6], [-12, 146, 1.2, 7]] as const) ice.push(...cluster(u, floorAt(site, u, v), v, s, ['#63c8ee', '#b9f0ff', '#3d9fdc'], k * 17));
  const skyGlow: BufferGeometry[] = [];
  const sky = ISLANDS.flatMap((i, k) => (i.site === site ? island(site, i, k, GLASS, skyGlow) : []));
  // The rope bridge: planks, two hand ropes, and the cords between.
  const point = (t: number): P3 => {
    const [x, y, z] = ropeAt(t);
    const [u, v] = intoSite(site, x, z);
    return [u, y - site.y, v];
  };
  const [a, b] = [point(0), point(1)];
  const side = Math.atan2(b[0] - a[0], b[2] - a[2]);
  for (let i = 0; i < ROPE.n * 5; i++) {
    const p = point((i + 0.5) / (ROPE.n * 5));
    sky.push(...moved([box(ROPE.hw * 2, 0.14, 0.75, 0, 0, 0, i % 4 ? '#6a5648' : '#7d6a5c')], at(p[0], p[1], p[2], side)));
  }
  for (const s of [-1, 1]) {
    const rope = (up: number): P3[] => Array.from({ length: 12 }, (_, i) => {
      const p = point(i / 11);
      return [p[0] + Math.cos(side) * s * ROPE.hw, p[1] + up, p[2] - Math.sin(side) * s * ROPE.hw];
    });
    sky.push(limb(rope(1.15), 0.08, 0.08, '#8c7a66', 4, 30, 0), limb(rope(0.1), 0.09, 0.09, '#8c7a66', 4, 30, 0));
    for (let i = 1; i < 30; i++) {
      const p = point(i / 30);
      sky.push(box(0.06, 1.1, 0.06, p[0] + Math.cos(side) * s * ROPE.hw, p[1] + 0.6, p[2] - Math.sin(side) * s * ROPE.hw, '#8c7a66'));
    }
  }
  return { near: mergeGeometries(near), town: mergeGeometries(town), fine: mergeGeometries(fine), sky: mergeGeometries(sky), glow: mergeGeometries(glow), skyGlow: mergeGeometries(skyGlow), crystal: mergeGeometries(ice) };
}
