import { Kind, createRng, rockSolid, shardSolid, towerSolid, type Solid } from '@reincarnate/shared';
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, IcosahedronGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ATLAS, SOLID_UV, type Rect } from './textures';

const UP = new Vector3(0, 1, 0);

/** Collects bark tubes and foliage cards into one geometry (one draw call per tree LOD). */
class PlantBuilder {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly sway: number[] = [];
  private readonly idx: number[] = [];

  private vertex(p: Vector3, n: Vector3, u: number, v: number, c: Color, shade: number, sway: number): void {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.col.push(c.r * shade, c.g * shade, c.b * shade);
    this.sway.push(sway);
  }

  tube(points: Vector3[], radii: number[], sides: number, color: Color, flex: number): void {
    const base = this.pos.length / 3;
    const dir = new Vector3();
    const a = new Vector3();
    const b = new Vector3();
    const n = new Vector3();
    points.forEach((p, i) => {
      dir.subVectors(points[Math.min(i + 1, points.length - 1)]!, points[Math.max(i - 1, 0)]!).normalize();
      a.set(1, 0, 0).addScaledVector(dir, -dir.x).normalize();
      b.crossVectors(dir, a);
      for (let s = 0; s <= sides; s++) {
        const t = (s / sides) * Math.PI * 2;
        n.set(0, 0, 0).addScaledVector(a, Math.cos(t)).addScaledVector(b, Math.sin(t));
        this.vertex(p.clone().addScaledVector(n, radii[i]!), n, SOLID_UV[0], SOLID_UV[1], color,
          0.8 + 0.35 * ((s * 7 + i * 3) % 3) / 2, flex * p.y * p.y);
      }
    });
    for (let i = 0; i < points.length - 1; i++) {
      for (let s = 0; s < sides; s++) {
        const k = base + i * (sides + 1) + s;
        this.idx.push(k, k + 1, k + sides + 1, k + 1, k + sides + 2, k + sides + 1);
      }
    }
  }

  /** Quad spanned by two half-axes. `soft` is the centre its lighting normals point away from. */
  card(center: Vector3, u: Vector3, v: Vector3, rect: Rect, color: Color, shade: number, soft: Vector3, sway: number): void {
    const base = this.pos.length / 3;
    const p = new Vector3();
    const n = new Vector3();
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      p.copy(center).addScaledVector(u, su).addScaledVector(v, sv);
      n.subVectors(p, soft).normalize().addScaledVector(UP, 0.45).normalize();
      this.vertex(p, n, rect[0] + ((su + 1) / 2) * rect[2], rect[1] + ((sv + 1) / 2) * rect[3], color, shade, sway);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aSway', new BufferAttribute(new Float32Array(this.sway), 1));
    g.setIndex(this.idx);
    return g;
  }
}

/** Width and height (metres) that enclose each plant at scale 1; impostors are baked to this frame. */
export const PLANT_SIZE: readonly (readonly [number, number])[] = [
  [7.6, 6.6], [8.6, 9.2], [6.2, 11.6], [5.6, 9.6], [13.2, 10.2], [11.6, 8.6], [9.6, 8.4], [7.4, 9], [11, 6.8], [6.6, 7.2],
];

/** `detail` 0 is the closest level, 2 the farthest real geometry. */
export function buildPlant(kind: number, detail: 0 | 1 | 2): BufferGeometry {
  const b = new PlantBuilder();
  const rng = createRng(100 + kind);
  const sides = [7, 5, 3][detail]!;
  const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

  if (kind === Kind.pine) {
    b.tube([v3(0, -0.4, 0), v3(0.06, 5, 0), v3(0, 10.8, 0)], [0.27, 0.16, 0.03], sides, new Color('#5b4433'), 0.0007);
    const layers = [11, 8, 5][detail]!;
    const arms = [8, 6, 4][detail]!;
    const green = new Color('#4a6a38');
    for (let l = 0; l < layers; l++) {
      const t = l / (layers - 1);
      const y = 1.9 + t * 8.6;
      const len = 2.75 * (1 - t) ** 0.8 + 0.42;
      for (let a = 0; a < arms; a++) {
        const ang = (a / arms) * Math.PI * 2 + l * 0.9 + rng() * 0.35;
        const out = v3(Math.cos(ang), -0.32 + t * 0.5, Math.sin(ang)).normalize();
        const side = v3(-Math.sin(ang), 0.12 * (rng() - 0.5), Math.cos(ang));
        const reach = len * (0.88 + rng() * 0.24);
        b.card(v3(0, y, 0).addScaledVector(out, reach * 0.5), out.clone().multiplyScalar(reach * 0.55),
          side.multiplyScalar(reach * [0.42, 0.52, 0.75][detail]!), ATLAS.needles, green,
          0.35 + (l % 2) * 0.25 + t * 0.5 + rng() * 0.15, v3(0, y - 1.4, 0), 0.03 + t * 0.07);
      }
    }
    return b.build();
  }

  if (kind === Kind.bamboo) {
    const stalks = [6, 5, 4][detail]!;
    const leafCards = [8, 5, 3][detail]!;
    const green = new Color('#6f8b43');
    for (let s = 0; s < stalks; s++) {
      const ang = (s / stalks) * 6.283 + rng();
      const r = 0.25 + rng() * 0.75;
      const lean = 0.5 + rng() * 0.9;
      const h = 7 + rng() * 2;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      const at = (t: number) => v3(x + Math.cos(ang) * lean * t * t, h * t, z + Math.sin(ang) * lean * t * t);
      const n = detail === 0 ? 6 : 3;
      const pts = Array.from({ length: n + 1 }, (_, i) => at(i / n));
      pts[0]!.y = -0.3;
      b.tube(pts, pts.map((_, i) => 0.055 * (1 - (i / n) * 0.75)), Math.max(3, sides - 2),
        new Color(s % 3 === 0 ? '#9aa052' : '#6b8840'), 0.0035);
      for (let k = 0; k < leafCards; k++) {
        const t = 0.4 + ((k + rng() * 0.6) / leafCards) * 0.6;
        const p = at(t);
        const la = rng() * 6.283;
        const size = [0.72, 0.95, 1.3][detail]! * (0.85 + rng() * 0.3);
        const out = v3(Math.cos(la), -0.25, Math.sin(la)).normalize();
        const up = v3(-Math.sin(la) * 0.5, 0.85, Math.cos(la) * 0.5).normalize();
        b.card(p.clone().addScaledVector(out, size * 0.85), out.clone().multiplyScalar(size), up.multiplyScalar(size * 0.8),
          ATLAS.bamboo, green, 0.6 + t * 0.4 + rng() * 0.15, v3(0, h * 0.5, 0), 0.0035 * p.y * p.y + 0.03);
      }
    }
    return b.build();
  }

  if (kind === Kind.cloud) {
    // Old mountain pine: a leaning, twisted trunk under wide storeys of needles, lit on top and dark below.
    const bark = new Color('#4b4740');
    const trunk = [v3(0, -0.6, 0), v3(0.42, 1, 0.12), v3(0.2, 2.4, -0.2), v3(-0.7, 3.9, 0.05), v3(-0.5, 5.3, 0.25), v3(0.35, 6.6, 0.1), v3(0.55, 7.9, 0)];
    b.tube(trunk, [0.56, 0.4, 0.34, 0.28, 0.21, 0.12, 0.04], sides, bark, 0.0007);
    for (let r = 0; r < 5 && detail < 2; r++) {
      const a = r * 1.3 + 0.4;
      b.tube([v3(0.05, 0.6, 0), v3(Math.cos(a) * 0.6, 0.1, Math.sin(a) * 0.6), v3(Math.cos(a) * 1.5, -0.35, Math.sin(a) * 1.5)], [0.24, 0.16, 0.03], 4, bark, 0);
    }
    const pads: [ang: number, reach: number, y: number, r: number, from: number][] = [
      [0.2, 3.7, 3.7, 1.75, 2], [2.9, 4.1, 4.3, 1.95, 3], [4.6, 3.2, 4.1, 1.6, 2], [1.5, 3.1, 4.9, 1.7, 3], [5.5, 3.5, 5.4, 1.75, 4], [3.6, 2.8, 5.9, 1.7, 4],
      [0.8, 2.3, 6.3, 1.6, 4], [2.2, 2, 6.9, 1.55, 5], [4.9, 1.7, 7.2, 1.5, 5], [0.1, 1.2, 7.8, 1.45, 5], [3.4, 0.7, 8.4, 1.5, 6],
    ];
    const top = new Color('#70834a');
    const under = new Color('#1b2f24');
    const tone = new Color();
    const per = [46, 15, 5][detail]!;
    const card = [0.5, 0.86, 1.55][detail]!;
    for (const [ang, reach, y, r, from] of pads) {
      const start = trunk[from]!;
      const c = v3(start.x + Math.cos(ang) * reach, y, start.z + Math.sin(ang) * reach);
      if (detail < 2) {
        const mid = start.clone().lerp(c, 0.5);
        mid.y -= 0.32;
        b.tube([start, mid, c.clone().setY(y - 0.14)], [0.16, 0.1, 0.03], detail === 0 ? 5 : 3, bark, 0.0008);
      }
      const heart = c.clone().setY(y - 1.3);
      for (let k = 0; k < per; k++) {
        const q = Math.sqrt((k + 0.4) / per);
        const a = k * 2.4 + ang;
        const out = v3(Math.cos(a), 0, Math.sin(a));
        const storey = (rng() - 0.35) * 0.5;
        const p = c.clone().addScaledVector(out, q * r).add(v3(0, (1 - q * q) * r * 0.36 + storey, 0));
        // Sprays fan outwards and tip up, so a storey has body from the side and from above.
        const tilt = 0.1 + rng() * 0.6 - q * 0.3;
        const u = v3(out.x, tilt, out.z).normalize().multiplyScalar(card * (0.8 + rng() * 0.45));
        const v = v3(-out.z, (rng() - 0.5) * 1.1, out.x).normalize().multiplyScalar(card * 0.85);
        const lit = Math.min(1, Math.max(0, (p.y - y + 0.18) / 0.75));
        tone.copy(under).lerp(top, lit * (0.75 + rng() * 0.3));
        b.card(p, u, v, ATLAS.needles, tone, 1, heart, 0.02 + p.y * 0.005);
      }
    }
    return b.build();
  }

  if (kind === Kind.sakura || kind === Kind.weeping) {
    buildSakura(b, kind === Kind.weeping, detail, rng);
    return b.build();
  }

  if (kind === Kind.palm) {
    // A slender trunk that leans out and then up again, under arching fronds.
    const at = (t: number) => v3(1.5 * t * (1.6 - t) - 0.9, 6.6 * t, 0.25 * Math.sin(t * 3));
    const n = [7, 4, 2][detail]!;
    const pts = Array.from({ length: n + 1 }, (_, i) => at(i / n));
    pts[0]!.y = -0.4;
    b.tube(pts, pts.map((_, i) => 0.2 - 0.09 * (i / n) + (i === 0 ? 0.09 : 0)), sides, new Color('#8a7458'), 0.0012);
    const top = at(1);
    const heart = top.clone().setY(top.y - 1.2);
    const fronds = [15, 11, 7][detail]!;
    const tone = new Color();
    const half = (from: 0 | 1): Rect => [ATLAS.fern[0] + ATLAS.fern[2] * 0.5 * from, ATLAS.fern[1], ATLAS.fern[2] * 0.5, ATLAS.fern[3]];
    for (let k = 0; k < fronds; k++) {
      const a = k * 2.4 + rng() * 0.4;
      const age = k / fronds;
      // Young fronds stand, old ones hang.
      let rise = 0.75 - age * 1.15;
      const wide = [0.62, 0.72, 1][detail]! * (0.9 + rng() * 0.25);
      const long = 2.9 + rng() * 0.6;
      const p = top.clone();
      for (const part of [0, 1] as const) {
        const along = v3(Math.cos(a), rise, Math.sin(a)).normalize();
        const mid = p.clone().addScaledVector(along, long * 0.25);
        tone.set('#90a84e').lerp(new Color('#56702c'), age * 0.8 + rng() * 0.2);
        b.card(mid, along.clone().multiplyScalar(long * 0.27), v3(-Math.sin(a), 0.25, Math.cos(a)).multiplyScalar(wide), half(part), tone, 0.95 - part * 0.1, heart, 0.09 + part * 0.1);
        p.addScaledVector(along, long * 0.5);
        rise -= 0.95;
      }
    }
    return b.build();
  }

  if (kind === Kind.acacia) {
    // Umbrella thorn: limbs fan out to one wide, flat storey of fine leaves.
    const bark = new Color('#6d5844');
    b.tube([v3(0, -0.5, 0), v3(0.12, 0.9, 0.05), v3(-0.06, 2, 0)], [0.36, 0.23, 0.19], sides, bark, 0.0008);
    const top = new Color('#94994f');
    const under = new Color('#3c4a22');
    const tone = new Color();
    const per = [44, 16, 6][detail]!;
    const size = [0.5, 0.82, 1.35][detail]!;
    const pads: [ang: number, reach: number, y: number, r: number][] = [[0.3, 2.7, 4.9, 1.9], [1.6, 2.5, 5.3, 1.8], [2.8, 2.9, 4.7, 1.9], [4.1, 2.6, 5.1, 1.85], [5.3, 2.8, 5, 1.8], [0.8, 0.5, 5.6, 2]];
    for (const [ang, reach, y, r] of pads) {
      const c = v3(Math.cos(ang) * reach, y, Math.sin(ang) * reach);
      const from = v3(-0.03, 1.6 + rng() * 0.35, 0);
      const mid = from.clone().lerp(c, 0.5).setY(from.y + (y - from.y) * 0.62);
      b.tube([from, mid, c], [0.15, 0.09, 0.025], Math.max(3, sides - 2), bark, 0.0012);
      const heart = c.clone().setY(y - 1.6);
      for (let k = 0; k < per; k++) {
        const q = Math.sqrt((k + 0.5) / per);
        const a = k * 2.4 + ang;
        const p = c.clone().add(v3(Math.cos(a) * q * r, (1 - q * q) * 0.42 + (rng() - 0.6) * 0.4, Math.sin(a) * q * r));
        const turn = rng() * 6.283;
        const lit = Math.min(1, Math.max(0, (p.y - y + 0.25) / 0.6));
        tone.copy(under).lerp(top, lit * (0.75 + rng() * 0.25));
        const s = size * (0.8 + rng() * 0.4);
        b.card(p, v3(Math.cos(turn), (rng() - 0.5) * 0.5, Math.sin(turn)).multiplyScalar(s), v3(-Math.sin(turn), 0.25 + rng() * 0.45, Math.cos(turn)).multiplyScalar(s * 0.8), ATLAS.leaves, tone, 1, heart, 0.03 + p.y * 0.005);
      }
    }
    return b.build();
  }

  if (kind === Kind.dead) {
    // Burnt long ago: a wrung trunk and clawing boughs, no leaf left.
    const coal = new Color('#37302e');
    b.tube([v3(0, -0.5, 0), v3(0.22, 0.9, 0.1), v3(-0.16, 2.1, -0.08), v3(0.2, 3.5, 0.12), v3(-0.05, 4.9, 0), v3(0.35, 6.5, 0.1)], [0.5, 0.32, 0.25, 0.18, 0.1, 0.015], sides, coal, 0.0004);
    const boughs = [9, 7, 5][detail]!;
    for (let k = 0; k < boughs; k++) {
      const a = k * 2.3 + 0.3;
      const y = 1.7 + (k / boughs) * 3;
      const reach = 2.7 - (k / boughs) * 1.2;
      const from = v3(0, y, 0);
      const elbow = v3(Math.cos(a) * reach * 0.5, y + 0.35 + rng() * 0.3, Math.sin(a) * reach * 0.5);
      const end = v3(Math.cos(a + 0.3) * reach, y + 1.5 + rng() * 0.7, Math.sin(a + 0.3) * reach);
      b.tube([from, elbow, end], [0.13, 0.08, 0.012], Math.max(3, sides - 2), coal, 0.001);
      for (let t = 0; t < 3 && detail < 2; t++) {
        const from2 = elbow.clone().lerp(end, t * 0.3);
        const b2 = a + (t % 2 ? 1 : -1) * (0.8 + rng() * 0.5);
        b.tube([from2, from2.clone().add(v3(Math.cos(b2) * 0.75, 0.45 + rng() * 0.4, Math.sin(b2) * 0.75))], [0.04, 0.008], 3, coal, 0.0014);
      }
    }
    return b.build();
  }

  const peach = kind === Kind.peach;
  const bark = new Color(peach ? '#5a4238' : '#66523d');
  const tall = peach ? 1.9 : 3;
  b.tube([v3(0, -0.4, 0), v3(0.12, tall * 0.5, 0.05), v3(-0.05, tall, 0), v3(0.1, tall * 1.45, 0.1)],
    [0.34, 0.23, 0.17, 0.06], sides, bark, 0.0015);
  const crown = v3(0, peach ? 3.6 : 4.9, 0);
  const blobs: { c: Vector3; r: number }[] = [];
  const count = peach ? 8 : 15;
  for (let i = 0; i < count; i++) {
    const ang = i * 2.4;
    if (peach) {
      const ring = i === 0 ? 0 : 1.95 * (0.75 + rng() * 0.3);
      blobs.push({ c: v3(Math.cos(ang) * ring, crown.y + (i === 0 ? 0.95 : (rng() - 0.5) * 1.2), Math.sin(ang) * ring), r: 1.02 * (0.85 + rng() * 0.3) });
      continue;
    }
    // Clumps spiral up an egg-shaped crown.
    const t = i / (count - 1);
    const ring = Math.sin(Math.min(1, t * 0.86 + 0.22) * Math.PI) ** 0.7 * 2.35 * (0.8 + rng() * 0.35);
    blobs.push({ c: v3(Math.cos(ang) * ring, 3.1 + t * 4.3, Math.sin(ang) * ring), r: 1.12 * (0.8 + rng() * 0.4) });
  }
  if (detail < 2) {
    for (const { c } of blobs.slice(1, detail === 0 ? 8 : 5)) {
      const from = v3(0, tall * (0.72 + rng() * 0.3), 0);
      const mid = from.clone().lerp(c, 0.55);
      mid.y -= 0.12;
      b.tube([from, mid, c], [0.12, 0.075, 0.025], detail === 0 ? 5 : 3, bark, 0.0015);
    }
  }
  const per = (peach ? [15, 7, 3] : [13, 5, 2])[detail]!;
  const cardSize = [0.78, 1.15, 1.75][detail]! * (peach ? 1 : 1.02);
  const tone = new Color();
  const light = new Color(peach ? '#fbd3da' : '#76894a');
  const dark = new Color(peach ? '#c9788c' : '#1f3a20');
  for (const { c, r } of blobs) {
    for (let k = 0; k < per; k++) {
      // Even spread on a sphere, turned randomly so cards never line up.
      const y = 1 - ((k + 0.5) / per) * 1.75;
      const ang = k * 2.4 + rng();
      const ring = Math.sqrt(Math.max(0, 1 - y * y));
      const n = v3(Math.cos(ang) * ring, y, Math.sin(ang) * ring);
      const p = c.clone().addScaledVector(n, r * (0.55 + rng() * 0.35));
      const face = n.clone().add(v3(rng() - 0.5, rng() - 0.5, rng() - 0.5)).normalize();
      const u = v3(-face.z, 0.001, face.x).normalize();
      const v = new Vector3().crossVectors(face, u);
      const spin = rng() * 6.283;
      const u2 = u.clone().multiplyScalar(Math.cos(spin)).addScaledVector(v, Math.sin(spin));
      const v2 = new Vector3().crossVectors(face, u2);
      const s = cardSize * (0.8 + rng() * 0.4);
      // Each clump is bright above and deep below, and the whole crown darkens towards its foot.
      const lit = Math.min(1, Math.max(0, 0.42 + y * 0.5 + (p.y - crown.y) * 0.09 + (rng() - 0.5) * 0.3));
      tone.copy(dark).lerp(light, lit);
      b.card(p, u2.multiplyScalar(s), v2.multiplyScalar(s), peach ? ATLAS.blossom : ATLAS.leaves, tone, 1, crown, 0.03 + p.y * 0.007);
    }
  }
  return b.build();
}

/** Old cherry tree: a forked, leaning trunk under billowing clouds of blossom, or trailing curtains of it. */
function buildSakura(b: PlantBuilder, weeping: boolean, detail: 0 | 1 | 2, rng: () => number): void {
  const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const bark = new Color('#4a3631');
  const sides = [7, 5, 3][detail]!;
  b.tube([v3(0.1, -0.5, 0), v3(0.05, 0.3, 0), v3(0.26, 0.95, 0.1), v3(0.02, 1.7, -0.06), v3(0.14, 2.4, 0.02)], [0.58, 0.33, 0.25, 0.22, 0.17], sides, bark, 0.0006);
  // Main limbs: [heading, reach, height, where the crown sits].
  const limbs: [number, number, number, number][] = weeping
    ? [[0.2, 1.5, 6.4, 1.35], [1.7, 1.9, 5.9, 1.25], [3, 1.7, 6.2, 1.3], [4.3, 2, 5.7, 1.25], [5.4, 1.6, 6, 1.2]]
    : [[0.3, 3.1, 4.9, 1.75], [1.5, 2.7, 5.5, 1.65], [2.6, 3.3, 4.6, 1.75], [3.9, 2.9, 5.3, 1.7], [5.1, 3.2, 4.7, 1.7], [0.9, 1, 6.5, 1.75], [4.2, 1.3, 6.2, 1.55], [2.1, 4.1, 4, 1.25], [5.7, 4.2, 3.9, 1.2]];
  const white = new Color('#ffe3e8');
  const pink = new Color('#ea8ea6');
  const tone = new Color();
  const heart = v3(0, weeping ? 4.6 : 4.2, 0);
  const per = [weeping ? 26 : 46, weeping ? 12 : 17, 6][detail]!;
  const size = [0.5, 0.8, 1.4][detail]!;
  limbs.forEach(([ang, reach, y, r], li) => {
    const c = v3(0.12 + Math.cos(ang) * reach, y, Math.sin(ang) * reach);
    if (detail < 2 || li < 4) {
      // Crooked boughs: low ones leave the trunk early and dip before they rise.
      const start = 1.15 + ((li * 0.37) % 1) * 1.1;
      const from = v3(0.12, start, 0);
      const bend = li % 2 ? 0.3 : -0.3;
      const side = v3(-Math.sin(ang), 0, Math.cos(ang));
      const p1 = from.clone().lerp(c, 0.33).addScaledVector(side, bend).add(v3(0, 0.22, 0));
      const p2 = from.clone().lerp(c, 0.68).addScaledVector(side, -bend * 0.8).add(v3(0, -0.12, 0));
      const end = c.clone().setY(y - 0.1);
      if (detail === 2) b.tube([from, p2], [0.11, 0.05], 3, bark, 0.0012);
      else b.tube([from, p1, p2, end], [0.15, 0.105, 0.065, 0.02], Math.max(3, sides - 2), bark, 0.0012);
      // Twigs fork off towards the rim of each cloud.
      for (let k = 0; k < 4 && detail === 0; k++) {
        const a = ang + (k - 1.5) * 0.8;
        b.tube([k % 2 ? p1 : p2, c.clone().add(v3(Math.cos(a) * r * 0.8, r * (0.35 - k * 0.2), Math.sin(a) * r * 0.8))], [0.05, 0.012], 3, bark, 0.002);
      }
    }
    for (let k = 0; k < per; k++) {
      const q = 1 - ((k + 0.5) / per) * 1.62;
      const a = k * 2.4 + li + rng() * 0.6;
      const ring = Math.sqrt(Math.max(0, 1 - q * q));
      const n = v3(Math.cos(a) * ring, q, Math.sin(a) * ring);
      const p = c.clone().add(v3(n.x * r, n.y * r * 0.66, n.z * r).multiplyScalar(0.72 + rng() * 0.3));
      // Cards mostly face outwards but tumble, so no two line up.
      const face = n.clone().add(v3(rng() - 0.5, rng() - 0.3, rng() - 0.5).multiplyScalar(0.9)).normalize();
      const u = v3(-face.z, 0.02, face.x).normalize();
      const v = new Vector3().crossVectors(face, u);
      const spin = rng() * 6.283;
      const u2 = u.clone().multiplyScalar(Math.cos(spin)).addScaledVector(v, Math.sin(spin));
      const v2 = new Vector3().crossVectors(face, u2);
      const s = size * (0.8 + rng() * 0.45) * (r / 1.6);
      // Sunlit tops bleach towards white, undersides keep a deep rose.
      const lit = Math.min(1, Math.max(0, (q + 0.75) / 1.5));
      tone.copy(pink).lerp(white, Math.min(1, Math.max(0, lit * lit * 0.95 + (rng() - 0.5) * 0.4)));
      b.card(p, u2.multiplyScalar(s), v2.multiplyScalar(s), ATLAS.blossom, tone, 0.58 + 0.5 * lit + (rng() - 0.5) * 0.12, heart, 0.03 + p.y * 0.006);
    }
    if (!weeping) return;
    // Curtains of blossom hanging from the rim.
    const strands = [9, 6, 3][detail]!;
    for (let k = 0; k < strands; k++) {
      const a = ang + ((k + 0.5) / strands - 0.5) * 3.1 + rng() * 0.2;
      const top = v3(c.x + Math.cos(a) * r, y - 0.1, c.z + Math.sin(a) * r);
      const drop = 2 + rng() * 2.2;
      const parts = [4, 2, 1][detail]!;
      for (let j = 0; j < parts; j++) {
        const t = (j + 0.5) / parts;
        const at = top.clone().add(v3(Math.cos(a) * t * 0.5, -drop * t, Math.sin(a) * t * 0.5));
        const wide = [0.26, 0.4, 0.75][detail]! * (1.15 - t * 0.5);
        const turn = a + Math.PI / 2 + (rng() - 0.5) * 1.6;
        tone.copy(pink).lerp(white, rng() * 0.45);
        b.card(at, v3(Math.cos(turn) * wide, 0, Math.sin(turn) * wide), v3(0, (drop / parts) * 0.62, 0), ATLAS.blossom, tone, 0.98 - t * 0.2, heart, 0.07 + t * 0.12);
      }
    }
  });
}

/** Splits shared vertices and gives each face its own normal and colour. */
function facet(geo: BufferGeometry, tint: (center: Vector3, normal: Vector3, out: Color) => void): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const colors = new Float32Array(p.count * 3);
  const c = new Color();
  const center = new Vector3();
  const normal = new Vector3();
  const v = new Vector3();
  for (let i = 0; i < p.count; i += 3) {
    center.set(0, 0, 0);
    for (let k = 0; k < 3; k++) center.addScaledVector(v.fromBufferAttribute(p, i + k), 1 / 3);
    tint(center, normal.fromBufferAttribute(n, i), c);
    for (let k = 0; k < 3; k++) c.toArray(colors, (i + k) * 3);
  }
  g.setAttribute('color', new BufferAttribute(colors, 3));
  return g;
}

const jitter = (x: number, y: number, z: number, seed: number): number => {
  const h = Math.sin(Math.round(x * 53) * 12.9898 + Math.round(y * 53) * 78.233 + Math.round(z * 53) * 37.719 + seed) * 43758.5453;
  return h - Math.floor(h);
};

const solidGeometry = (s: Solid): BufferGeometry => new BufferGeometry()
  .setAttribute('position', new BufferAttribute(s.positions, 3)).setIndex(new BufferAttribute(s.indices, 1));

export function buildRock(detail: 1 | 2 | 3): BufferGeometry {
  const g = solidGeometry(rockSolid(detail));
  g.computeVertexNormals();
  g.setAttribute('color', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
  return g;
}

/** A cluster of splinters with hard facets. */
export function buildShard(): BufferGeometry {
  const g = solidGeometry(shardSolid()).toNonIndexed();
  g.computeVertexNormals();
  g.setAttribute('color', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
  return g;
}

/** Bones, blocks of ice and mines, in the colours they were put together with. `hard` keeps every face flat. */
export function buildRelic(s: Solid, hard: boolean): BufferGeometry {
  const whole = solidGeometry(s).setAttribute('color', new BufferAttribute(s.colors!, 3));
  const g = hard ? whole.toNonIndexed() : whole;
  g.computeVertexNormals();
  return g;
}

/** Unit limestone tower. The green channel marks how wooded the surface is. */
export function buildTower(detail: 0 | 1 | 2): BufferGeometry {
  const g = solidGeometry(towerSolid([16, 11, 8][detail]!, [14, 9, 7][detail]!));
  g.computeVertexNormals();
  const p = g.getAttribute('position');
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) colors[i * 3 + 1] = Math.min(1, Math.max(0, (p.getY(i) - 0.74) * 6));
  g.setAttribute('color', new BufferAttribute(colors, 3));
  return g;
}

/** Unit floating island: hanging crags below, a wooded dome on top. */
export function buildIsle(): BufferGeometry {
  const g = new CylinderGeometry(1, 0.05, 1, 22, 9);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const r = Math.hypot(x, z);
    const t = 0.5 - p.getY(i);
    if (r < 1e-4) {
      p.setY(i, t <= 0 ? 0.13 : -0.84);
      continue;
    }
    const ang = Math.atan2(z, x);
    // A full brim, then a quick taper, then a long ragged root.
    const taper = t < 0.18 ? 1 - t * 0.9 : 0.84 * Math.max(0, 1 - (t - 0.18) / 0.82) ** 1.25;
    const rough = 1 + 0.17 * Math.sin(ang * 3 + 2) + 0.12 * Math.sin(ang * 7 + t * 5) + (jitter(x, t, z, 8) - 0.5) * 0.22;
    const f = (taper * rough + 0.02) / r;
    const hang = t * (0.8 + 0.3 * Math.sin(ang * 5 + 1) * (1 - t));
    p.setXYZ(i, x * f, t <= 0 ? 0.04 : -hang, z * f);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const at = g.getAttribute('position');
  const wooded = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) wooded[i * 3 + 1] = at.getY(i) > -0.03 ? 1 : 0;
  g.setAttribute('color', new BufferAttribute(wooded, 3));
  const parts = [g.toNonIndexed()];
  const rng = createRng(12);
  for (let i = 0; i < 26; i++) {
    const a = rng() * 6.283;
    const r = 0.25 + Math.sqrt(rng()) * 0.66;
    const size = 0.07 + rng() * 0.07;
    const crown = new IcosahedronGeometry(size, 1);
    crown.scale(1, 0.8 + rng() * 0.5, 1).translate(Math.cos(a) * r, 0.09 + size * 0.8, Math.sin(a) * r);
    parts.push(facet(crown, (_c, _n, out) => out.setRGB(0, 1, 0)));
  }
  return mergeGeometries(parts);
}

/** Four-sided roof with upswept corners; `w`, `d` are half-extents. */
export function roof(w: number, d: number, h: number, y: number, lift: number): BufferGeometry {
  const n = 10;
  const pos: number[] = [];
  const idx: number[] = [];
  for (const under of [0, 1]) {
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const u = (i / n) * 2 - 1;
        const v = (j / n) * 2 - 1;
        const m = Math.max(Math.abs(u), Math.abs(v));
        const corner = (Math.abs(u) * Math.abs(v)) ** 4;
        pos.push(u * w * (1 + corner * 0.05), y + h * (1 - m) ** 1.5 + corner * lift - under * 0.18, v * d * (1 + corner * 0.05));
      }
    }
    const o = under * (n + 1) ** 2;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = o + j * (n + 1) + i;
        if (under) idx.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1);
        else idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  return g;
}

/** One colour all over. `roofing` gets tiles from the `crafted` material. */
export function paint(geo: BufferGeometry, hex: string, roofing = false): BufferGeometry {
  const c = new Color(hex);
  const g = facet(geo, (_p, _n, out) => out.copy(c));
  return g.setAttribute('aRoof', new BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(roofing ? 1 : 0), 1));
}
export const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string) =>
  paint(new BoxGeometry(w, h, d).translate(x, y, z), hex);
export const post = (r: number, h: number, x: number, z: number, y: number, hex: string) =>
  paint(new CylinderGeometry(r, r, h, 10).translate(x, y + h / 2, z), hex);

/**
 * Sets of brackets that carry the eaves, all around a storey of half width `w` and half depth `d`: a block on the wall, an arm
 * that reaches out, a second one across it, and the beam they hold. `y` is their lower edge.
 */
export function brackets(w: number, d: number, y: number, size: number, gap: number, wood: string, trim: string): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  const reach = size * 1.5;
  for (const [len, off, turned] of [[w, d, false], [d, w, true]] as const) {
    const n = Math.max(1, Math.round((len * 2) / gap));
    for (const s of [-1, 1]) {
      for (let i = 0; i <= n; i++) {
        const a = -len + (i / n) * len * 2;
        const at = (bw: number, bh: number, bd: number, up: number, out: number, hex: string) => parts.push(turned ? box(bd, bh, bw, s * (off + out), y + up, a, hex) : box(bw, bh, bd, a, y + up, s * (off + out), hex));
        at(size * 0.5, size * 0.4, size * 0.5, size * 0.2, size * 0.2, trim);
        at(size * 0.3, size * 0.3, reach, size * 0.5, reach * 0.45, wood);
        at(size * 1.3, size * 0.28, size * 0.28, size * 0.78, reach * 0.8, trim);
      }
      const long = len * 2 + reach * 2;
      parts.push(turned ? box(size * 0.3, size * 0.3, long, s * (off + reach * 0.85), y + size * 1.05, 0, wood) : box(long, size * 0.3, size * 0.3, 0, y + size * 1.05, s * (off + reach * 0.85), wood));
    }
  }
  return parts;
}
/** Small beasts that sit in a row on a ridge running out to a corner, from the inner end to the outer. */
export function ridgeBeasts(from: readonly [number, number, number], to: readonly [number, number, number], n: number, size: number, hex: string): BufferGeometry[] {
  return Array.from({ length: n }, (_, i) => {
    const t = n > 1 ? i / (n - 1) : 0;
    const p = from.map((v, k) => v + (to[k]! - v) * t) as [number, number, number];
    return [box(size * 0.5, size * 0.9, size * 0.5, p[0], p[1] + size * 0.45, p[2], hex), box(size * 0.34, size * 0.4, size * 0.34, p[0] + Math.sign(to[0]) * size * 0.16, p[1] + size * 1.05, p[2] + Math.sign(to[2]) * size * 0.16, hex)];
  }).flat();
}

const RED = '#9c3a2b';
const TILE = '#3f5f63';
const STONE = '#b0aca0';
const GOLD = '#c9a253';

/** Open-fronted teahouse on a stone plinth, with a two-tiered roof. The front faces -X, towards the pond. */
export function buildTeahouse(): BufferGeometry {
  const WOOD = '#6b4630';
  const DARK = '#3c2a20';
  const PAPER = '#e2d3ae';
  const SHINGLE = '#a68f58';
  const parts: BufferGeometry[] = [box(12.4, 2.2, 9.4, 0, -0.5, 0, '#8d887b'), box(12.8, 0.14, 9.8, 0, 0.62, 0, '#a49e8e'),
    box(1.4, 0.6, 2.8, -6.8, 0, 0, '#9a9485'), box(11.2, 0.12, 8.2, 0, 0.72, 0, WOOD)];
  for (let i = 0; i < 5; i++) {
    for (const s of [-1, 1]) parts.push(post(0.13, 3.1, -5 + i * 2.5, s * 3.7, 0.7, WOOD));
  }
  for (const s of [-1, 1]) for (const z of [-1.3, 1.3]) parts.push(post(0.13, 3.1, s * 5, z, 0.7, WOOD));
  parts.push(box(6.8, 2.9, 4.8, 0.6, 2.2, 0, PAPER));
  for (let i = 0; i <= 6; i++) for (const s of [-1, 1]) parts.push(box(0.1, 2.9, 0.08, -2.8 + i * 1.133, 2.2, s * 2.42, DARK));
  for (let i = 0; i <= 4; i++) for (const s of [-1, 1]) parts.push(box(0.08, 2.9, 0.1, 0.6 + s * 3.42, 2.2, -2.4 + i * 1.2, DARK));
  for (const y of [0.9, 1.7, 2.6, 3.5]) parts.push(box(6.96, 0.09, 4.96, 0.6, y, 0, DARK));
  // Railings, broken by the entrance.
  for (const y of [1.15, 1.6]) {
    for (const s of [-1, 1]) parts.push(box(10, 0.07, 0.07, 0, y, s * 3.7, WOOD), box(0.07, 0.07, 2.3, -5, y, s * 2.5, WOOD));
    parts.push(box(0.07, 0.07, 7.4, 5, y, 0, WOOD));
  }
  parts.push(...brackets(5, 3.7, 3.35, 0.3, 1.25, WOOD, DARK), ...brackets(3, 1.95, 5.3, 0.24, 1, WOOD, DARK));
  parts.push(box(10.6, 0.26, 8, 0, 3.85, 0, DARK), paint(roof(6.9, 5.5, 1.5, 3.9, 0.7), SHINGLE, true), box(6, 1.1, 3.9, 0, 5.2, 0, PAPER));
  for (let i = 0; i <= 5; i++) for (const s of [-1, 1]) parts.push(box(0.1, 1.1, 0.08, -3 + i * 1.2, 5.2, s * 1.96, DARK));
  parts.push(box(6.4, 0.2, 4.3, 0, 5.7, 0, DARK), paint(roof(4.4, 3.4, 1.9, 5.75, 0.6), SHINGLE, true), box(3.2, 0.22, 0.3, 0, 7.62, 0, DARK));
  return mergeGeometries(parts);
}

export function buildGate(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (const x of [-5.6, -2.9, 2.9, 5.6]) {
    const inner = Math.abs(x) < 4;
    parts.push(post(0.34, inner ? 7.2 : 5.6, x, 0, 0, RED), box(1.1, 1.3, 1.1, x, 0.25, 0, STONE));
  }
  parts.push(
    box(6.6, 0.45, 0.5, 0, 5.5, 0, RED), box(6.9, 0.5, 0.55, 0, 7, 0, RED), box(2.6, 0.95, 0.2, 0, 6.25, 0.12, '#26383a'),
    box(2.75, 0.1, 0.24, 0, 6.76, 0.12, GOLD), box(2.75, 0.1, 0.24, 0, 5.75, 0.12, GOLD),
    paint(roof(4.6, 1.7, 1.5, 7.3, 0.75), TILE, true), box(4.2, 0.22, 0.22, 0, 8.72, 0, GOLD),
  );
  parts.push(...brackets(3, 0.22, 7, 0.3, 1.2, '#7c3226', GOLD));
  for (const s of [-1, 1]) {
    // Cloud scrolls where the posts meet the beam.
    for (const q of [-1, 1]) parts.push(box(0.7, 0.24, 0.16, s * 2.9 + q * 0.62, 5.14, 0, GOLD), box(0.4, 0.22, 0.14, s * 2.9 + q * 0.48, 4.93, 0, GOLD));
    parts.push(box(3, 0.4, 0.45, s * 4.25, 4.6, 0, RED), paint(roof(2.3, 1.35, 1.1, 5.5, 0.55).translate(s * 4.9, 0, 0), TILE, true));
  }
  return mergeGeometries(parts);
}

export function buildPagoda(): BufferGeometry {
  const parts: BufferGeometry[] = [box(12.4, 2.4, 12.4, 0, -0.5, 0, STONE), box(3, 0.7, 2, 0, 0, 6.8, STONE)];
  let y = 0.7;
  for (let t = 0; t < 4; t++) {
    const w = 4.2 - t * 0.72;
    const h = 3.5 - t * 0.35;
    parts.push(box(w * 1.7, h, w * 1.7, 0, y + h / 2, 0, '#d8cdb4'));
    for (const i of [-1, -0.36, 0.36, 1]) {
      for (const s of [-1, 1]) {
        parts.push(post(0.17, h, i * w, s * w, y, RED));
        if (Math.abs(i) < 1) parts.push(post(0.17, h, s * w, i * w, y, RED));
      }
    }
    parts.push(box(1.7 - t * 0.2, h * 0.68, w * 1.7 + 0.12, 0, y + h * 0.34, 0, '#5b3a2a'));
    y += h;
    parts.push(...brackets(w, w, y - 0.72, 0.42 - t * 0.04, 1.5, '#7c3226', '#c9a253'));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(...ridgeBeasts([sx * w * 1.05, y + 0.62, sz * w * 1.05], [sx * w * 1.38, y + 0.5, sz * w * 1.38], 3, 0.2, '#2e474b'));
    parts.push(box(w * 2.2, 0.28, w * 2.2, 0, y, 0, RED), paint(roof(w * 1.55, w * 1.55, t === 3 ? 2.6 : 1.7, y + 0.1, 0.8), TILE, true));
    y += 0.95;
  }
  parts.push(post(0.14, 2.8, 0, 0, y + 1, GOLD));
  return mergeGeometries(parts);
}
