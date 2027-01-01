import { GARDEN_WALKS, LANTERNS, WALK_HALF, clamp, createRng, heightAt, lerp } from '@reincarnate/shared';
import { BufferAttribute, BufferGeometry, Color, InstancedMesh, LatheGeometry, Mesh, MeshBasicMaterial, Vector2, type Material } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { meshHeight } from './glen';
import { pose } from './sanctuary';
import { box, paint } from './shapes';
import { SURFACE_GLSL, patchMaterial, surface } from './uniforms';

const KERB = 0.16;
const INNER = WALK_HALF - KERB;
/** Sampling distance along a walk. */
const DS = 0.1;
/** Where the ground climbs faster than this, paving gives way to steps of this rise. */
const STEEP = 0.17;
const RISE = 0.15;

interface Point { x: number; z: number; dx: number; dz: number; y: number }
interface Walk { at: Point[]; flat: [number, number][]; steps: [number, number][] }

/** Smooth centre line with a smoothed height, split into paved stretches and flights of steps. */
function survey(line: readonly (readonly [number, number])[]): Walk {
  const at: Point[] = [];
  let carry = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i]!;
    const [bx, bz] = line[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    for (let d = carry; d < len; d += DS) at.push({ x: lerp(ax, bx, d / len), z: lerp(az, bz, d / len), dx: 0, dz: 1, y: 0 });
    carry = (carry - len) % DS;
    if (carry < 0) carry += DS;
  }
  const n = at.length;
  const pick = (i: number) => at[clamp(i, 0, n - 1)]!;
  const raw: number[] = [];
  at.forEach((p, i) => {
    const [a, b] = [pick(i - 4), pick(i + 4)];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    [p.dx, p.dz] = [(b.x - a.x) / len, (b.z - a.z) / len];
    // Never below the ground anywhere across its width.
    raw.push(Math.max(...[-INNER, 0, INNER].map((o) => meshHeight(p.x - p.dz * o, p.z + p.dx * o))));
  });
  at.forEach((p, i) => {
    let sum = 0;
    for (let k = -6; k <= 6; k++) sum += raw[clamp(i + k, 0, n - 1)]!;
    p.y = Math.max(sum / 13, raw[i]! - 0.02) + 0.04;
  });
  const flat: [number, number][] = [];
  const steps: [number, number][] = [];
  let from = 0;
  for (let i = 0; i < n - 1;) {
    const ahead = pick(i + 8);
    if (Math.abs(ahead.y - at[i]!.y) / (8 * DS) < STEEP) { i++; continue; }
    if (i > from) flat.push([from, i]);
    let j = i + 1;
    while (j < n - 1 && Math.abs(at[j]!.y - at[i]!.y) < RISE && j - i < 9) j++;
    steps.push([i, j]);
    from = i = j;
  }
  if (from < n - 1) flat.push([from, n - 1]);
  return { at, flat, steps };
}

let surveyed: Walk[] | undefined;
const walks = (): Walk[] => (surveyed ??= GARDEN_WALKS.map(survey));

/** How far the paving or step at a point lies above feet at height `y`; 0 beside the walks. */
export function walkLift(x: number, y: number, z: number): number {
  if (x < 0 || x > 24 || z < -64 || z > 8) return 0;
  let best = WALK_HALF;
  let top = y;
  for (const w of walks()) {
    for (let i = 0; i < w.at.length; i++) {
      const p = w.at[i]!;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d >= best) continue;
      best = d;
      const s = w.steps.find(([a, b]) => i >= a && i < b);
      top = s ? Math.max(w.at[s[0]]!.y, w.at[s[1]]!.y) : p.y;
    }
  }
  return clamp(top - y, 0, 0.28);
}

/** Distance from a point to the centre of the nearest other walk. */
function toOthers(x: number, z: number, self: number): number {
  let best = Infinity;
  walks().forEach((w, k) => { if (k !== self) for (let i = 0; i < w.at.length; i += 2) best = Math.min(best, Math.hypot(w.at[i]!.x - x, w.at[i]!.z - z)); });
  return best;
}

/** Ribbon of fitted flagstones; the pattern comes from a texture, so it costs next to nothing to draw. */
export function createPaving(): Mesh {
  const pos: number[] = [];
  const walk: number[] = [];
  const way: number[] = [];
  const idx: number[] = [];
  walks().forEach((w, k) => {
    for (const [a, b] of w.flat) {
      const rows = Math.max(1, Math.round((b - a) / 4));
      const base = pos.length / 3;
      for (let j = 0; j <= rows; j++) {
        const i = Math.round(lerp(a, b, j / rows));
        const p = w.at[i]!;
        for (const u of [-1, 1]) {
          // Side walks tuck under the one they branch off from.
          pos.push(p.x - p.dz * u * INNER, p.y - (k > 1 ? 0.006 * k : 0), p.z + p.dx * u * INNER);
          walk.push((u + 1) / 2, (i * DS) / (INNER * 8) + k * 0.37);
          way.push(p.dx, p.dz);
        }
        if (j) { const q = base + j * 2; idx.push(q - 2, q - 1, q, q - 1, q + 1, q); }
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aWalk', new BufferAttribute(new Float32Array(walk), 2));
  g.setAttribute('aWay', new BufferAttribute(new Float32Array(way), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new Mesh(g, surface({ }, {
    key: 'paving',
    vertexPars: 'attribute vec2 aWalk, aWay; varying vec2 vWalk, vWay;',
    position: 'vWalk = aWalk; vWay = aWay;',
    fragmentPars: `varying vec2 vWalk, vWay; uniform sampler2D uPaving, uNoise; uniform float uWet; ${SURFACE_GLSL}`,
    bumpy: true,
    color: /* glsl */ `
      vec3 cut = texture2D(uPaving, vWalk).rgb;
      vec2 way = normalize(vWay);
      vec2 tilt = (cut.rg - 0.5) * 2.2;
      gBump = vec3(-way.y, 0.0, way.x) * tilt.x + vec3(way.x, 0.0, way.y) * tilt.y;
      float stone = smoothstep(0.2, 0.3, cut.b);
      float mid = texture2D(uNoise, vWorld.xz * 0.13).g;
      float grain = flatTex(uCliff, vWorld.xz * 0.9, stone, 0.22);
      // Three quarries: slate, grey and warm sandstone, told apart by how light the stone is.
      vec3 hue = mix(vec3(0.185, 0.18, 0.165), vec3(0.28, 0.255, 0.215), smoothstep(0.42, 0.6, cut.b));
      hue = mix(hue, vec3(0.39, 0.315, 0.225), smoothstep(0.66, 0.78, cut.b));
      vec3 slab = hue * (0.45 + cut.b) * mix(1.0, grain, 0.45) * (0.85 + mid * 0.3);
      // Moss fills the joints and creeps in from the shady rims.
      float soft = texture2D(uMoss, vWorld.xz * 0.9).b;
      float creep = smoothstep(0.5, 0.72, mid + abs(vWalk.x - 0.5) * 0.42 + (0.5 - cut.b) * 0.25) * 0.75;
      diffuseColor.rgb = mix(vec3(0.075, 0.1, 0.022) * (0.3 + soft * 1.3), slab, stone * (1.0 - creep));
      // Feet have polished the middle.
      gRough = mix(1.0, mix(0.8 - 0.25 * (1.0 - abs(vWalk.x - 0.5) * 2.0), 0.22, uWet), stone * (1.0 - creep));`,
  }, 0.22));
  m.receiveShadow = true;
  return m;
}

/** Kerbs on both sides and granite steps, as chamfered blocks. Same attributes as the driftwood. */
export function buildStonework(): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const rng = createRng(47);
  const c = new Color();
  /** Block over the quad a-b (near edge) and d-e (far edge), given as x, top, z. */
  const block = (q: readonly (readonly [number, number, number])[], deep: number, hex: string) => {
    c.set(hex).multiplyScalar(0.8 + rng() * 0.34);
    const mx = q.reduce((s, p) => s + p[0], 0) / 4;
    const mz = q.reduce((s, p) => s + p[2], 0) / 4;
    const ring = (cut: number, drop: number) => q.map(([x, y, z]) => {
      const d = Math.hypot(x - mx, z - mz);
      return [x - ((x - mx) / d) * cut, y - drop, z - ((z - mz) / d) * cut];
    });
    const rings = [ring(0, deep), ring(0, 0.028), ring(0.035, 0)];
    const tri = (a: number[], b: number[], d: number[], shade: number) => { for (const p of [a, b, d]) { pos.push(p[0]!, p[1]!, p[2]!); col.push(c.r * shade, c.g * shade, c.b * shade); } };
    for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const [a, b, d, e] = [rings[r]![i]!, rings[r]![j]!, rings[r + 1]![i]!, rings[r + 1]![j]!];
      tri(a, b, d, r ? 1.08 : 0.8);
      tri(b, e, d, r ? 1.08 : 0.8);
    }
    const t = rings[2]!;
    tri(t[0]!, t[1]!, t[2]!, 1);
    tri(t[0]!, t[2]!, t[3]!, 1);
  };
  walks().forEach((w, k) => {
    const side = (p: Point, o: number, up: number): [number, number, number] => [p.x - p.dz * o, p.y + up, p.z + p.dx * o];
    for (const [a, b] of w.steps) {
      const [p, q] = [w.at[a]!, w.at[b]!];
      // Level with its upper end, or the ground would show behind the next riser.
      const top = Math.max(p.y, q.y);
      // The nosing reaches over the step below.
      const climb = q.y > p.y;
      const lip = 0.05;
      const [s, e] = [{ ...p, x: p.x - (climb ? p.dx * lip : 0), z: p.z - (climb ? p.dz * lip : 0), y: top }, { ...q, x: q.x + (climb ? 0 : q.dx * lip), z: q.z + (climb ? 0 : q.dz * lip), y: top }];
      const joint = (rng() - 0.5) * 0.9;
      for (const [l, r] of [[-INNER, joint - 0.006], [joint + 0.006, INNER]] as const) block([side(s, l, 0), side(s, r, 0), side(e, r, 0), side(e, l, 0)], 0.4, '#8d8475');
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i < w.at.length - 4;) {
        const j = Math.min(w.at.length - 1, i + 6 + Math.floor(rng() * 4));
        const [p, q] = [w.at[i]!, w.at[j]!];
        const mid = w.at[(i + j) >> 1]!;
        i = j;
        if (toOthers(mid.x - mid.dz * s * WALK_HALF, mid.z + mid.dx * s * WALK_HALF, k) < WALK_HALF + 0.25) continue;
        const steep = Math.abs(q.y - p.y) / ((j - i || 8) * DS) > STEEP || w.steps.some(([a, b]) => a < j && b > i - 8);
        const up = steep ? 0.11 : 0.05;
        const gap = 0.006;
        const [a, b] = [{ ...p, x: p.x + p.dx * gap, z: p.z + p.dz * gap }, { ...q, x: q.x - q.dx * gap, z: q.z - q.dz * gap }];
        block([side(a, s * INNER, up), side(a, s * WALK_HALF, up), side(b, s * WALK_HALF, up), side(b, s * INNER, up)], 1.6, '#7f776a');
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.computeVertexNormals();
  return g;
}

/** Snow-viewing lanterns of carved granite; their windows glow. */
export function createLanterns(mat: Material): InstancedMesh[] {
  const turned = (points: readonly (readonly [number, number])[], sides = 6) => paint(new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), sides), '#8f8c82');
  const parts = [
    turned([[0, 0.1], [0.34, 0.1], [0.34, -0.3]].reverse() as [number, number][]), turned([[0.3, 0.1], [0.26, 0.17], [0.15, 0.22], [0.125, 0.3], [0.12, 0.78], [0.15, 0.86], [0.17, 0.88]], 12),
    turned([[0.14, 0.86], [0.33, 0.97], [0.35, 1.05], [0, 1.05]]),
    turned([[0, 1.4], [0.22, 1.4], [0.56, 1.36], [0.57, 1.42], [0.34, 1.53], [0.14, 1.62], [0, 1.64]]), turned([[0.05, 1.6], [0.1, 1.66], [0.11, 1.72], [0.06, 1.8], [0, 1.87]], 10),
  ];
  for (let i = 0; i < 6; i++) parts.push(box(0.055, 0.36, 0.055, 0, 1.22, 0.22, '#8f8c82').rotateY((i * Math.PI) / 3));
  const light = new LatheGeometry([new Vector2(0.17, 1.06), new Vector2(0.17, 1.39)], 6);
  const flame = patchMaterial(new MeshBasicMaterial({ color: new Color(1.5, 0.86, 0.36) }));
  return [[mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; })), mat], [light, flame]].map(([g, m], k) => {
    const mesh = new InstancedMesh(g as BufferGeometry, m as Material, LANTERNS.length);
    LANTERNS.forEach(([x, z, s], i) => mesh.setMatrixAt(i, pose(x, heightAt(x, z), z, i * 1.3, s)));
    mesh.castShadow = mesh.receiveShadow = k === 0;
    mesh.computeBoundingSphere();
    return mesh;
  });
}
