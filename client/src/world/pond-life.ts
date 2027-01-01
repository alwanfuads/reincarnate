import { FOOTBRIDGES, POND, WATER_Y, createRng, footbridgeY, heightAt, pondShore, type Footbridge } from '@reincarnate/shared';
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, LatheGeometry, Matrix4, Mesh,
  MeshLambertMaterial, Quaternion, Vector2, Vector3, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createKoi, lotusField, pose, type Crowd } from './sanctuary';
import { G, SURFACE_GLSL, WIND_GLSL, patchMaterial, surface } from './uniforms';

const REACH = 150;
const Y = new Vector3(0, 1, 0);

/** Plain coloured parts that merge into one mesh. */
class Parts {
  private readonly list: BufferGeometry[] = [];

  add(geo: BufferGeometry, hex: string, shade: (p: Vector3) => number = () => 1): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    const p = g.getAttribute('position');
    const col = new Float32Array(p.count * 3);
    const c = new Color();
    const v = new Vector3();
    for (let i = 0; i < p.count; i++) c.set(hex).multiplyScalar(shade(v.fromBufferAttribute(p, i))).toArray(col, i * 3);
    g.setAttribute('color', new BufferAttribute(col, 3));
    this.list.push(g);
    return this;
  }

  ball(x: number, y: number, z: number, sx: number, sy: number, sz: number, hex: string, detail = 2): this {
    const under = (p: Vector3) => 0.72 + 0.28 * Math.min(1, Math.max(0, (p.y - y) / sy + 0.8));
    return this.add(new IcosahedronGeometry(1, detail).scale(sx, sy, sz).translate(x, y, z), hex, under);
  }

  /** Tapered rod between two points. */
  rod(a: readonly [number, number, number], b: readonly [number, number, number], r0: number, r1: number, hex: string, sides = 6, open = false): this {
    const [from, to] = [new Vector3(...a), new Vector3(...b)];
    const dir = to.clone().sub(from);
    const g = new CylinderGeometry(r1, r0, dir.length(), sides, 1, open);
    g.applyQuaternion(new Quaternion().setFromUnitVectors(Y, dir.clone().normalize()));
    return this.add(g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2), hex);
  }

  /** Squared timber between two points. */
  beam(a: Vector3, b: Vector3, w: number, h: number, hex: string): this {
    const len = a.distanceTo(b);
    const g = new BoxGeometry(w, h, len + 0.02);
    const look = new Matrix4().lookAt(b, a, Y);
    return this.add(g.applyMatrix4(look).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), hex);
  }

  build(): BufferGeometry { return mergeGeometries(this.list); }
}

/** Arched footbridge in red lacquer with bronze onion caps, as in old Japanese gardens. */
function buildBridge(bridge: Footbridge): BufferGeometry {
  const { a, b, hw } = bridge;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [dx, dz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const P = (t: number, side: number, up: number): Vector3 => new Vector3(a[0] + dx * len * t - dz * side, footbridgeY(bridge, t) + up, a[1] + dz * len * t + dx * side);
  const m = new Parts();
  const RED = '#7b3a2a';
  const DARK = '#33221b';
  const planks = 30;
  for (let i = 0; i < planks; i++) {
    const t = (i + 0.5) / planks;
    const g = new BoxGeometry(hw * 2 + 0.1, 0.05, (len / planks) * 0.9);
    const tilt = Math.atan2(footbridgeY(bridge, t + 0.01) - footbridgeY(bridge, t - 0.01), len * 0.02);
    g.rotateX(-tilt).rotateY(Math.atan2(dx, dz));
    const p = P(t, 0, -0.035);
    m.add(g.translate(p.x, p.y, p.z), i % 3 ? '#7d6350' : '#6c5545');
  }
  const n = 12;
  for (const s of [-1, 1]) {
    const edge = s * (hw + 0.03);
    for (let i = 0; i < n; i++) {
      const [t, u] = [i / n, (i + 1) / n];
      m.beam(P(t, edge, -0.13), P(u, edge, -0.13), 0.1, 0.22, RED);
      m.beam(P(t, edge, 0.68), P(u, edge, 0.68), 0.085, 0.07, RED);
      m.beam(P(t, edge, 0.42), P(u, edge, 0.42), 0.045, 0.055, RED);
      m.beam(P(t, edge, 0.17), P(u, edge, 0.17), 0.045, 0.045, RED);
      if (i % 6 && i % 2 === 0) m.beam(P(t, edge, 0), P(t, edge, 0.66).add(new Vector3(0.001, 0, 0)), 0.05, 0.05, RED);
    }
    for (const t of [0, 0.5, 1]) {
      const p = P(t, edge, 0);
      m.add(new CylinderGeometry(0.062, 0.066, 1.05, 10).translate(p.x, p.y + 0.32, p.z), RED);
      m.add(new CylinderGeometry(0.072, 0.072, 0.09, 10).translate(p.x, p.y + 0.84, p.z), DARK);
      const cap = [[0.1, 0], [0.13, 0.05], [0.07, 0.1], [0.12, 0.17], [0.11, 0.23], [0.04, 0.3], [0, 0.36]].map(([r, y]) => new Vector2(r! * 0.62, y! * 0.62));
      m.add(new LatheGeometry(cap, 10).translate(p.x, p.y + 0.88, p.z), '#7d6a47');
    }
    // Piles stand in the stream bed, tied by a cross beam.
    for (const t of [0.3, 0.7]) {
      const p = P(t, s * (hw - 0.1), -0.2);
      const foot = heightAt(p.x, p.z) - 0.6;
      m.add(new CylinderGeometry(0.075, 0.09, p.y - foot, 8).translate(p.x, (p.y + foot) / 2, p.z), '#5f3326');
    }
  }
  // Stone abutments carry both ends.
  for (const t of [-0.03, 1.03]) {
    const p = P(Math.min(1, Math.max(0, t)), 0, 0);
    const out = (t < 0 ? -0.2 : 0.2);
    m.add(new BoxGeometry(hw * 2 + 0.5, 1, 0.75).rotateY(Math.atan2(dx, dz)).translate(p.x + dx * out, p.y - 0.56, p.z + dz * out), '#85827a');
  }
  for (const t of [0.3, 0.7]) m.beam(P(t, -hw - 0.18, -0.3), P(t, hw + 0.18, -0.3), 0.11, 0.13, RED);
  return m.build();
}

/** Little egret, standing in the shallows and waiting for fish. Faces +z. */
function egret(stoop: number): BufferGeometry {
  const W = '#f1f1ec';
  const head: [number, number, number] = [0, 0.98 - stoop * 0.3, 0.3 + stoop * 0.22];
  return new Parts()
    .rod([0.05, -0.3, 0], [0.045, 0.45, -0.02], 0.012, 0.014, '#26282a', 5).rod([-0.05, -0.3, 0.1], [-0.045, 0.45, -0.02], 0.012, 0.014, '#26282a', 5)
    .add(new IcosahedronGeometry(1, 2).scale(0.11, 0.125, 0.25).rotateX(-0.35).translate(0, 0.56, -0.03), W)
    .add(new IcosahedronGeometry(1, 1).scale(0.07, 0.04, 0.17).rotateX(-0.6).translate(0, 0.47, -0.25), '#dcdcd6')
    .rod([0, 0.62, 0.14], [0, 0.72, 0.29], 0.055, 0.035, W).rod([0, 0.72, 0.29], [0, 0.84 - stoop * 0.12, 0.2 + stoop * 0.14], 0.036, 0.026, W).rod([0, 0.84 - stoop * 0.12, 0.2 + stoop * 0.14], head, 0.026, 0.026, W)
    .ball(head[0], head[1], head[2] + 0.02, 0.035, 0.036, 0.06, W, 1)
    .rod([head[0], head[1] - 0.005, head[2] + 0.06], [head[0], head[1] - 0.04 - stoop * 0.05, head[2] + 0.24], 0.013, 0.002, '#1d1d1f', 5).build();
}

export function duck(drake: boolean): BufferGeometry {
  const m = new Parts().ball(0, 0.05, 0, 0.12, 0.095, 0.22, drake ? '#8a5a34' : '#857867').ball(0, 0.04, 0.12, 0.095, 0.085, 0.1, drake ? '#4a2547' : '#9a8f7f', 1)
    .rod([0, 0.08, 0.16], [0, 0.2, 0.2], 0.05, 0.038, drake ? '#96592e' : '#8d8274').ball(0, 0.22, 0.21, 0.046, 0.046, 0.062, drake ? '#e9dcc0' : '#8d8274', 1)
    .rod([0, 0.215, 0.26], [0, 0.2, 0.33], 0.02, 0.014, drake ? '#b8332a' : '#4a4540', 5).rod([0, 0.08, -0.18], [0, 0.13, -0.29], 0.05, 0.01, drake ? '#3d4b57' : '#6b6154', 5);
  if (drake) for (const s of [-1, 1]) m.ball(s * 0.075, 0.16, -0.06, 0.018, 0.075, 0.07, '#a8682f', 1);
  return m.build();
}

/** Turtles sun themselves on the driftwood, frogs sit on lily pads. */
function turtle(): BufferGeometry {
  const m = new Parts().ball(0, 0.05, 0, 0.13, 0.085, 0.16, '#47492f').ball(0, 0.02, 0, 0.14, 0.035, 0.17, '#7d7446', 1).rod([0, 0.05, 0.14], [0, 0.1, 0.23], 0.03, 0.028, '#5c6335');
  for (const sx of [-1, 1]) for (const z of [0.1, -0.1]) m.rod([sx * 0.09, 0.02, z], [sx * 0.17, -0.02, z * 1.35], 0.028, 0.018, '#5c6335', 5);
  return m.build();
}
function frog(): BufferGeometry {
  const m = new Parts().add(new IcosahedronGeometry(1, 1).scale(0.05, 0.04, 0.07).rotateX(-0.4).translate(0, 0.045, 0), '#5f8f2c');
  for (const s of [-1, 1]) m.ball(s * 0.025, 0.085, 0.04, 0.014, 0.014, 0.014, '#d9b83c', 1).ball(s * 0.05, 0.02, -0.03, 0.022, 0.022, 0.045, '#4d7a25', 1);
  return m.build();
}

/** Cattails: a fan of narrow leaves and a few brown heads. */
function cattail(): BufferGeometry {
  const rng = createRng(83);
  const m = new Parts();
  for (let i = 0; i < 13; i++) {
    const a = rng() * 6.283;
    const r = rng() * 0.28;
    const h = 0.9 + rng() * 0.8;
    const out = 0.1 + rng() * 0.38;
    const [x, z, c, s] = [Math.cos(a) * r, Math.sin(a) * r, Math.cos(a), Math.sin(a)];
    const leaf = new BufferGeometry();
    const w = 0.022;
    const mid: [number, number, number] = [x + c * out * 0.35, h * 0.6, z + s * out * 0.35];
    const q = [x - s * w, -0.2, z + c * w, x + s * w, -0.2, z - c * w, mid[0] - s * w, mid[1], mid[2] + c * w, mid[0] + s * w, mid[1], mid[2] - c * w, x + c * out, h, z + s * out];
    const tri = [0, 1, 2, 1, 3, 2, 2, 3, 4].flatMap((k) => q.slice(k * 3, k * 3 + 3));
    leaf.setAttribute('position', new BufferAttribute(new Float32Array(tri), 3));
    leaf.setAttribute('normal', new BufferAttribute(new Float32Array(tri.map((_, k) => (k % 3 === 1 ? 0.9 : k % 3 === 0 ? c * 0.4 : s * 0.4))), 3));
    m.add(leaf, i % 3 ? '#54742f' : '#7d8a3e', (p) => 0.55 + Math.min(1, p.y) * 0.6);
  }
  for (const [x, z, h] of [[0.05, 0.04, 1.45], [-0.12, 0.1, 1.25], [0.1, -0.14, 1.6]] as const) {
    m.rod([x, 0, z], [x * 1.4, h, z * 1.4], 0.008, 0.006, '#7a8244', 3, true).rod([x * 1.4, h - 0.02, z * 1.4], [x * 1.42, h + 0.17, z * 1.42], 0.022, 0.014, '#5a3419', 5, true);
  }
  return m.build();
}

function dragonfly(): BufferGeometry {
  const m = new Parts().rod([0, 0, 0.03], [0, 0.005, -0.09], 0.007, 0.004, '#8f3324', 5).ball(0, 0.002, 0.035, 0.013, 0.011, 0.011, '#54231c', 1);
  for (const s of [-1, 1]) for (const z of [0.02, -0.005]) {
    const g = new BufferGeometry();
    const v = [0, 0.008, z, s * 0.085, 0.012, z + 0.012, s * 0.085, 0.012, z - 0.014];
    g.setAttribute('position', new BufferAttribute(new Float32Array(v), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    m.add(g, '#cfd8d6');
  }
  return m.build();
}

/** Red lacquered bridges over the streams of the valley and the cherry gardens. */
export function createBridges(): Mesh[] {
  const mat = surface({ vertexColors: true }, {
      key: 'old lacquer',
      fragmentPars: `uniform sampler2D uNoise; ${SURFACE_GLSL}`,
      bumpy: true,
      // Rain and sun have worn the lacquer down to grey wood in places; the feet are damp.
      color: /* glsl */ `
        float streak = texture2D(uNoise, vec2(vWorld.x + vWorld.z, vWorld.y * 0.35) * 0.9).r;
        float patchy = texture2D(uNoise, vWorld.xz * 0.23 + vWorld.y * 0.31).g;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.095, 0.07), 0.55 * smoothstep(0.45, 0.72, patchy * 0.6 + streak * 0.4));
        diffuseColor.rgb *= (0.7 + streak * 0.55) * mix(0.45, 1.0, smoothstep(-3.0, -2.2, vWorld.y));
        vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix);
        diffuseColor.rgb *= mix(1.0, triTex(uCliff, vWorld * vec3(1.3, 0.3, 1.3), wn, 1.0, 0.25), 0.4);
        // Sound lacquer still shines; bare wood does not.
        gRough = 0.38 + 0.5 * smoothstep(0.4, 0.7, patchy * 0.6 + streak * 0.4);`,
  });
  return FOOTBRIDGES.map((b) => {
    const m = new Mesh(buildBridge(b), mat);
    m.castShadow = m.receiveShadow = true;
    return m;
  });
}

/** Cattails where the bank is soft; they nod in the wind. */
export function createReeds(at: readonly Matrix4[]): InstancedMesh {
  const reeds = new InstancedMesh(cattail(), patchMaterial(new MeshLambertMaterial({ color: '#a89a80', vertexColors: true, side: DoubleSide }), {
    key: 'reeds',
    vertexPars: WIND_GLSL,
    position: 'float bend = max(position.y, 0.0); transformed.xz += windAt(instanceMatrix[3].xz + position.xz) * bend * bend * 0.07;',
    leafy: true,
  }), at.length);
  at.forEach((c, i) => reeds.setMatrixAt(i, c));
  reeds.computeBoundingSphere();
  return reeds;
}

/** Animals that keep still, merged into one mesh: kind, place, turn and size. */
export type Resting = readonly [kind: 'egret' | 'fishing' | 'turtle' | 'frog', x: number, y: number, z: number, turn: number, size: number];
export function createFauna(list: readonly Resting[]): Mesh {
  const shape = { egret: () => egret(0), fishing: () => egret(1), turtle, frog };
  return new Mesh(mergeGeometries(list.map(([kind, x, y, z, turn, s]) => shape[kind]().applyMatrix4(pose(x, y, z, turn, s)))), plain());
}
export const plain = (): MeshLambertMaterial => patchMaterial(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));

/** Everything that lives in and on the valley pond, and the bridge over its outlet. */
export class PondLife {
  readonly group = new Group();
  /** Left out of water reflections. */
  readonly unreflected: { visible: boolean }[];
  private readonly near = new Group();
  private readonly lotus: Crowd;
  private readonly flies: InstancedMesh;
  private readonly ducks: Mesh[];
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly p = new Vector3();
  private readonly one = new Vector3(1.5, 1.5, 1.5);

  constructor() {
    const koi = createKoi([[POND.x + 1.5, POND.z + 1, POND.rx, POND.rz, 15, 0.15, 0.62], [POND.x + 2.5, POND.z + 9, 5.5, 4.5, 8, 0.3, 0.8]], 0.27, 0.48);
    // Lotus roots in mud: the quiet near corner and the far bay, away from the falls and the current.
    const beds = [[6.2, -14.2, 0.62], [4.3, -12.6, 0.5], [7.8, -16.4, 0.55], [5.6, -16.9, 0.42], [-2.3, -13.6, 0.5], [-3.8, -15, 0.4], [-2.4, -37.4, 0.75], [0.6, -39.4, 0.8], [3.4, -38, 0.7], [5.8, -36.6, 0.8], [7.6, -33.6, 0.65], [1.8, -36.2, 0.55], [-4.2, -34, 0.6], [8.6, -30.4, 0.5]] as const;
    const at = beds.filter(([x, z]) => pondShore(x, z) < 0.97).map(([x, z, s], i) => pose(x, WATER_Y, z, i * 2.1, s * 0.72));
    const lotus = lotusField(at, new Matrix4(), '#b3a593');
    this.lotus = lotus.crowd;

    const rng = createRng(89);
    const clumps: Matrix4[] = [];
    for (let i = 0; i < 400 && clumps.length < 34; i++) {
      const a = rng() * 6.283;
      const e = 0.9 + rng() * 0.16;
      const [x, z] = [POND.x + Math.cos(a) * POND.rx * e, POND.z + Math.sin(a) * POND.rz * e];
      const y = heightAt(x, z);
      const bay = z < -34 || (x > 5 && z > -18) || (x < -2.5 && z > -14);
      if (bay && y > WATER_Y - 0.55 && y < WATER_Y + 0.12 && Math.hypot(x - 11, z + 23) > 4) clumps.push(pose(x, y, z, rng() * 6, 0.65 + rng() * 0.4));
    }
    const reeds = createReeds(clumps);

    const mat = plain();
    const fauna = createFauna([
      ['egret', 7.4, heightAt(7.4, -37.6) + 0.28, -37.6, -2, 1.05], ['fishing', -3.6, heightAt(-3.6, -39.2) + 0.28, -39.2, 0.9, 1],
      ['turtle', 10, WATER_Y + 0.62, -13.1, 2.2, 1], ['turtle', 11.1, WATER_Y + 0.72, -13.7, 2.5, 0.75],
      ...([[6.2, -14.2, 3], [-2.3, -13.6, 2], [3.4, -38, 0.5]] as const).map(([x, z, t]) => ['frog', x, WATER_Y + 0.06, z + 0.05, t, 1.2] as const),
    ]);

    this.ducks = [duck(true), duck(false), duck(false)].map((g, i) => {
      const d = new Mesh(g, mat);
      d.scale.setScalar(i === 2 ? 0.95 : 1.1);
      return d;
    });
    this.flies = new InstancedMesh(dragonfly(), mat, 8);
    this.flies.frustumCulled = false;
    this.near.add(koi, ...lotus.meshes, reeds, fauna, ...this.ducks, this.flies);
    this.group.add(this.near);
    this.unreflected = [koi, ...lotus.meshes, this.flies, fauna, ...this.ducks] as Object3D[];
  }

  update(cam: Vector3, fine: number): void {
    const d = Math.hypot(cam.x - POND.x, cam.z - POND.z);
    this.group.visible = d < REACH * 2;
    this.near.visible = d < REACH;
    if (!this.near.visible) return;
    this.lotus.update(cam, fine);
    const t = G.uTime.value;
    // A pair and a straggler paddle round the far half.
    this.ducks.forEach((k, i) => {
      const at = (s: number): [number, number] => {
        const a = s * 0.05 - i * 0.16 - (i === 2 ? 0.25 : 0);
        return [POND.x + 1.4 + Math.cos(a) * (3.6 + Math.sin(a * 3) * 0.8 + i * 0.35), POND.z - 3 + Math.sin(a) * (6 + Math.cos(a * 2) * 1.2)];
      };
      const [x, z] = at(t);
      const [nx, nz] = at(t + 0.5);
      k.position.set(x, WATER_Y + 0.015 * Math.sin(t * 2 + i * 2), z);
      k.rotation.set(0.03 * Math.sin(t * 2.3 + i), Math.atan2(nx - x, nz - z), 0);
    });
    // Dragonflies hang still, then dart to the next perch.
    for (let i = 0; i < this.flies.count; i++) {
      const s = t * 0.33 + i * 1.7;
      const k = Math.floor(s);
      const e = Math.min(1, (s - k) * 5);
      const spot = (n: number): [number, number, number] => {
        const r = (c: number) => Math.abs(Math.sin(n * 12.9898 + c * 78.233 + i * 37.7) * 43758.5453) % 1;
        return [POND.x + 1 + (r(1) - 0.5) * 13, WATER_Y + 0.35 + r(2) * 0.8, -15.5 + (r(3) - 0.5) * 8];
      };
      const [a, b] = [spot(k), spot(k + 1)];
      const ease = e * e * (3 - 2 * e);
      this.p.set(a[0] + (b[0] - a[0]) * ease, a[1] + (b[1] - a[1]) * ease + 0.03 * Math.sin(t * 7 + i), a[2] + (b[2] - a[2]) * ease);
      this.q.setFromAxisAngle(Y, Math.atan2(b[0] - a[0], b[2] - a[2]));
      this.flies.setMatrixAt(i, this.m.compose(this.p, this.q, this.one));
    }
    this.flies.instanceMatrix.needsUpdate = true;
  }
}
