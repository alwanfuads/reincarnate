import type { FoeId } from '@reincarnate/shared';
import { Bone, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Matrix4, Quaternion, Skeleton, SkinnedMesh, SphereGeometry, TorusGeometry, Vector3, type Material } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Joints of a night creature. Rigid parts hang on them; everything is one mesh and one draw. */
export const JOINTS = ['hips', 'chest', 'head', 'jaw', 'armL', 'foreL', 'armR', 'foreR', 'legL', 'shinL', 'legR', 'shinR', 'wingL', 'wingR', 'tail'] as const;
export type Joint = (typeof JOINTS)[number];
const PARENT: Record<Joint, Joint | null> = { hips: null, chest: 'hips', head: 'chest', jaw: 'head', armL: 'chest', foreL: 'armL', armR: 'chest', foreR: 'armR', legL: 'hips', shinL: 'legL', legR: 'hips', shinR: 'legR', wingL: 'chest', wingR: 'chest', tail: 'hips' };
type P3 = readonly [number, number, number];
type Frame = Record<Joint, P3>;

/** Builds the parts of a body where they are when it stands upright and looks along +z; left is +x. */
class Body {
  readonly parts: BufferGeometry[] = [];
  private on: Joint = 'hips';
  at(j: Joint): this { this.on = j; return this; }
  add(g: BufferGeometry, hex: string): this {
    const p = g.index ? g.toNonIndexed() : g;
    if (!p.getAttribute('normal')) p.computeVertexNormals();
    p.deleteAttribute('uv');
    const n = p.getAttribute('position').count;
    const c = new Color(hex);
    p.setAttribute('color', new BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]!), 3));
    const index = new Uint16Array(n * 4);
    const weight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) [index[i * 4], weight[i * 4]] = [JOINTS.indexOf(this.on), 1];
    this.parts.push(p.setAttribute('skinIndex', new BufferAttribute(index, 4)).setAttribute('skinWeight', new BufferAttribute(weight, 4)));
    return this;
  }
  ball([x, y, z]: P3, r: number, hex: string, sx = 1, sy = 1, sz = 1, detail = 8): this { return this.add(new SphereGeometry(r, detail, Math.max(5, detail - 2)).scale(sx, sy, sz).translate(x, y, z), hex); }
  /** From a to b, thick at the ends as given. */
  limb(a: P3, b: P3, r0: number, r1: number, hex: string, sides = 7): this {
    const [from, to] = [new Vector3(...a), new Vector3(...b)];
    const way = to.clone().sub(from);
    const g = new CylinderGeometry(r1, r0, way.length(), sides).applyMatrix4(new Matrix4().compose(from.add(to).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.normalize()), new Vector3(1, 1, 1)));
    return this.add(g, hex);
  }
  /** A long bone: thin shaft, two knuckles at each end. */
  bone(a: P3, b: P3, r: number, hex: string): this {
    this.limb(a, b, r, r * 0.85, hex, 6);
    for (const p of [a, b]) for (const s of [-1, 1]) this.ball([p[0] + s * r * 0.8, p[1], p[2]], r * 1.45, hex, 1, 1, 1, 6);
    return this;
  }
  horn(way: readonly P3[], r: number, hex: string): this {
    for (let i = 1; i < way.length; i++) this.limb(way[i - 1]!, way[i]!, r * (1 - (i - 1) / (way.length - 1)) + 0.002, r * (1 - i / (way.length - 1)) + 0.002, hex, 6);
    return this;
  }
  /** A thin skin through these points, seen from both sides. */
  skin(points: readonly P3[], faces: readonly (readonly [number, number, number])[], hex: string): this {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(points.flat()), 3));
    g.setIndex(faces.flatMap(([a, b, c]) => [a, b, c, a, c, b]));
    return this.add(g, hex);
  }
}

const BONE = '#b9ad8c';
const OLD = '#93876a';
const PIT = '#1a1512';
const RUST = '#6d4a36';
const CLOTH = '#3a332e';

const SKELETON: Frame = {
  hips: [0, 0.94, 0], chest: [0, 1.06, -0.01], head: [0, 1.47, 0], jaw: [0, 1.55, 0.0], armL: [0.19, 1.4, -0.01], foreL: [0.22, 1.12, -0.01], armR: [-0.19, 1.4, -0.01], foreR: [-0.22, 1.12, -0.01],
  legL: [0.095, 0.92, 0], shinL: [0.1, 0.5, 0.01], legR: [-0.095, 0.92, 0], shinR: [-0.1, 0.5, 0.01], wingL: [0, 1.3, 0], wingR: [0, 1.3, 0], tail: [0, 0.9, 0],
};
function skeleton(): Body {
  const b = new Body();
  b.at('hips').add(new TorusGeometry(0.095, 0.034, 6, 12).scale(1.2, 0.8, 1).rotateX(1.2).translate(0, 0.94, 0), BONE).ball([0, 0.97, -0.07], 0.05, OLD, 1.2, 1.3, 0.7);
  // A belt and what is left of a robe.
  b.add(new CylinderGeometry(0.155, 0.16, 0.05, 12, 1, true).scale(1, 1, 0.75).translate(0, 0.98, 0), RUST);
  for (const [x, z, w, l] of [[0, 0.115, 0.09, 0.34], [0.1, 0.09, 0.06, 0.22], [-0.1, 0.085, 0.07, 0.29], [0.03, -0.12, 0.11, 0.38], [-0.11, -0.08, 0.06, 0.25]] as const)
    b.skin([[x - w, 0.98, z], [x + w, 0.98, z], [x - w * 0.8, 0.98 - l * 0.8, z * 1.25], [x + w * 0.5, 0.98 - l, z * 1.3], [x + w * 0.95, 0.98 - l * 0.6, z * 1.2]], [[0, 2, 3], [0, 3, 1], [1, 3, 4]], CLOTH);
  b.at('chest');
  for (let i = 0; i < 8; i++) b.ball([0, 1.0 + i * 0.058, -0.055 - Math.sin(i * 0.45) * 0.025], 0.03, i % 2 ? OLD : BONE, 1, 0.8, 1, 6);
  // Ribs, widest in the middle, open at the front.
  for (let i = 0; i < 6; i++) {
    const r = [0.115, 0.14, 0.152, 0.155, 0.145, 0.115][i]!;
    for (const s of [-1, 1]) b.add(new TorusGeometry(r, 0.0125, 5, 9, 2.55).rotateZ(-Math.PI / 2 + 0.08).rotateX(Math.PI / 2).scale(s, 1, 0.78).rotateX(0.16).translate(0, 1.15 + i * 0.047, -0.01), i % 2 ? BONE : OLD);
  }
  b.add(new CylinderGeometry(0.02, 0.014, 0.2, 6).scale(1.5, 1, 0.6).translate(0, 1.29, 0.105), BONE);
  for (const s of [-1, 1]) b.limb([0, 1.43, 0.05], [s * 0.18, 1.425, -0.01], 0.014, 0.016, BONE, 6).add(new SphereGeometry(0.07, 7, 5).scale(1, 1.1, 0.35).translate(s * 0.1, 1.33, -0.1), OLD);
  // One dented plate on the sword arm's shoulder.
  b.add(new SphereGeometry(0.095, 10, 5, 0, Math.PI * 2, 0, 1.45).scale(1.05, 0.8, 1).rotateZ(0.35).translate(-0.2, 1.405, -0.01), RUST);
  b.at('head').limb([0, 1.44, -0.03], [0, 1.53, -0.02], 0.022, 0.024, OLD, 6).ball([0, 1.645, -0.012], 0.098, BONE, 0.9, 1, 1.1, 14).ball([0, 1.575, 0.048], 0.062, BONE, 0.95, 0.85, 0.85, 10);
  for (const s of [-1, 1]) b.ball([s * 0.036, 1.628, 0.082], 0.026, PIT, 1, 1, 0.55, 8).ball([s * 0.062, 1.588, 0.05], 0.025, BONE, 0.8, 0.6, 1.1, 6).ball([s * 0.036, 1.628, 0.094], 0.0075, '#ffcf7a', 1, 1, 0.6, 6);
  b.add(new ConeGeometry(0.014, 0.03, 3).translate(0, 1.592, 0.1), PIT);
  for (let i = -3; i <= 3; i++) b.add(new SphereGeometry(0.0085, 5, 4).scale(0.9, 1.5, 0.8).translate(i * 0.0135, 1.541, 0.092 - i * i * 0.0022), '#cfc4a2');
  b.at('jaw').add(new TorusGeometry(0.047, 0.014, 5, 10, Math.PI).rotateX(Math.PI / 2).scale(1, 1.1, 1.35).translate(0, 1.512, 0.034), BONE);
  for (let i = -2; i <= 2; i++) b.add(new SphereGeometry(0.008, 5, 4).scale(0.9, 1.4, 0.8).translate(i * 0.0135, 1.525, 0.09 - i * i * 0.003), '#cfc4a2');
  for (const s of [-1, 1]) {
    const side = s > 0 ? 'L' : 'R';
    b.at(`arm${side}`).bone([s * 0.19, 1.39, -0.01], [s * 0.22, 1.13, -0.01], 0.017, BONE);
    b.at(`fore${side}`).bone([s * 0.215, 1.115, -0.01], [s * 0.225, 0.875, 0.01], 0.011, BONE).limb([s * 0.232, 1.11, -0.015], [s * 0.237, 0.88, 0], 0.008, 0.008, OLD, 5).ball([s * 0.226, 0.84, 0.01], 0.026, BONE, 0.7, 1, 1.1, 6);
    for (let f = 0; f < 4; f++) b.limb([s * 0.226, 0.825, -0.01 + f * 0.015], [s * 0.21, 0.765, 0.0 + f * 0.016], 0.0065, 0.005, BONE, 4);
    b.at(`leg${side}`).bone([s * 0.095, 0.9, 0], [s * 0.1, 0.52, 0.01], 0.022, BONE);
    b.at(`shin${side}`).bone([s * 0.1, 0.49, 0.01], [s * 0.1, 0.1, -0.015], 0.017, BONE).limb([s * 0.122, 0.47, 0], [s * 0.118, 0.1, -0.02], 0.009, 0.009, OLD, 5).ball([s * 0.1, 0.505, 0.036], 0.024, BONE, 1, 1.1, 0.6, 6).ball([s * 0.1, 0.05, 0.0], 0.034, OLD, 0.9, 0.9, 1.5, 7);
    for (let f = -1; f <= 1; f++) b.limb([s * 0.1 + f * 0.016, 0.045, 0.03], [s * 0.1 + f * 0.024, 0.018, 0.145], 0.011, 0.007, BONE, 5);
  }
  // A chipped sword, rusted through; it points forward from the fist.
  b.at('foreR').limb([-0.222, 0.79, -0.09], [-0.222, 0.79, 0.07], 0.014, 0.014, '#33271f', 7).add(new TorusGeometry(0.02, 0.008, 5, 8).translate(-0.222, 0.79, -0.1), RUST);
  b.limb([-0.222, 0.72, 0.08], [-0.222, 0.86, 0.08], 0.014, 0.014, RUST, 6);
  const edge: P3[] = [[-0.222, 0.762, 0.085], [-0.222, 0.818, 0.085], [-0.222, 0.757, 0.42], [-0.222, 0.82, 0.36], [-0.222, 0.76, 0.8], [-0.222, 0.808, 0.62], [-0.222, 0.822, 0.66], [-0.222, 0.815, 0.84], [-0.222, 0.786, 0.96]];
  const spine: P3[] = edge.map(([x, y, z]) => [x + 0.009, (y + 0.79) / 2, z * 0.985]);
  for (const s of [1, -1]) {
    const pts: P3[] = [...edge, ...spine.map(([x, y, z]): P3 => [s > 0 ? x : -0.444 - x, y, z])];
    const f: [number, number, number][] = [];
    for (const way of [[0, 2, 4, 8], [1, 3, 5, 6, 7, 8]]) for (let i = 1; i < way.length; i++) f.push([way[i - 1]!, way[i]!, way[i]! + 9], [way[i - 1]!, way[i]! + 9, way[i - 1]! + 9]);
    b.skin(pts, f, s > 0 ? '#75685d' : '#665a50');
  }
  return b;
}

const SKIN = '#5e3a35';
const DARK = '#3d2827';
const PALE = '#80584c';
const HORN = '#2c2422';
const IMP: Frame = {
  hips: [0, 0.5, -0.03], chest: [0, 0.58, -0.02], head: [0, 0.84, 0.05], jaw: [0, 0.87, 0.09], armL: [0.145, 0.79, 0], foreL: [0.21, 0.58, -0.01], armR: [-0.145, 0.79, 0], foreR: [-0.21, 0.58, -0.01],
  legL: [0.08, 0.49, -0.02], shinL: [0.1, 0.27, 0.07], legR: [-0.08, 0.49, -0.02], shinR: [-0.1, 0.27, 0.07], wingL: [0.06, 0.78, -0.1], wingR: [-0.06, 0.78, -0.1], tail: [0, 0.48, -0.1],
};
function imp(): Body {
  const b = new Body();
  b.at('hips').ball([0, 0.5, -0.03], 0.105, SKIN, 1.05, 0.95, 0.9, 10);
  for (const [x, z, w, l] of [[0, 0.075, 0.07, 0.2], [0.02, -0.12, 0.08, 0.16]] as const) b.skin([[x - w, 0.5, z], [x + w, 0.5, z], [x - w * 0.5, 0.5 - l, z * 1.1], [x + w * 0.7, 0.5 - l * 0.8, z * 1.1]], [[0, 2, 3], [0, 3, 1]], '#2e2620');
  b.at('chest').ball([0, 0.63, -0.015], 0.115, SKIN, 1, 1.15, 0.85, 10).ball([0, 0.745, -0.02], 0.135, SKIN, 1.1, 0.85, 0.85, 12).ball([0, 0.66, 0.055], 0.075, PALE, 1, 1.35, 0.5, 8);
  for (const s of [-1, 1]) b.ball([s * 0.055, 0.745, 0.07], 0.06, PALE, 1, 0.8, 0.5, 8);
  for (let i = 0; i < 5; i++) b.add(new ConeGeometry(0.018, 0.055, 5).rotateX(-1.1).translate(0, 0.56 + i * 0.065, -0.13 + Math.abs(i - 2) * 0.008), HORN);
  b.at('head').limb([0, 0.8, 0], [0, 0.89, 0.05], 0.055, 0.05, SKIN, 8).ball([0, 0.965, 0.055], 0.112, SKIN, 0.98, 0.92, 1, 14).ball([0, 0.915, 0.125], 0.06, SKIN, 1.05, 0.6, 1, 10).ball([0, 0.94, 0.185], 0.018, DARK, 1.2, 0.8, 0.8, 7);
  // Heavy brows over small lit eyes.
  for (const s of [-1, 1]) {
    b.limb([s * 0.012, 0.975, 0.16], [s * 0.088, 1.005, 0.115], 0.018, 0.014, DARK, 6).ball([s * 0.046, 0.968, 0.144], 0.019, PIT, 1.15, 0.8, 0.6, 8).ball([s * 0.046, 0.967, 0.153], 0.0095, '#ffb23e', 1.1, 0.9, 0.6, 7);
    b.horn([[s * 0.055, 1.04, 0.07], [s * 0.095, 1.105, 0.06], [s * 0.115, 1.17, 0.02], [s * 0.1, 1.23, -0.03]], 0.027, HORN);
    b.skin([[s * 0.095, 0.985, 0.045], [s * 0.1, 0.93, 0.04], [s * 0.235, 1.03, -0.03], [s * 0.15, 0.985, 0.055]], [[0, 3, 2], [3, 1, 2], [0, 1, 3]], s > 0 ? SKIN : SKIN);
    b.add(new ConeGeometry(0.007, 0.028, 4).rotateX(Math.PI).translate(s * 0.032, 0.884, 0.168), '#d8ccae');
  }
  b.at('jaw').ball([0, 0.878, 0.105], 0.052, DARK, 1, 0.45, 1.1, 8);
  for (const s of [-1, 1]) b.add(new ConeGeometry(0.0075, 0.034, 4).translate(s * 0.022, 0.908, 0.155), '#d8ccae');
  for (const s of [-1, 1]) {
    const side = s > 0 ? 'L' : 'R';
    b.at(`arm${side}`).ball([s * 0.145, 0.785, 0], 0.052, SKIN).limb([s * 0.145, 0.785, 0], [s * 0.208, 0.59, -0.01], 0.042, 0.029, SKIN);
    b.at(`fore${side}`).ball([s * 0.21, 0.58, -0.01], 0.032, SKIN).limb([s * 0.21, 0.58, -0.01], [s * 0.22, 0.365, 0.03], 0.034, 0.022, DARK).ball([s * 0.22, 0.345, 0.035], 0.033, DARK, 0.75, 1, 1);
    for (let f = -1; f <= 1; f++) b.limb([s * 0.22, 0.335, 0.035 + f * 0.018], [s * 0.212, 0.275, 0.05 + f * 0.026], 0.011, 0.009, DARK, 5).horn([[s * 0.212, 0.278, 0.05 + f * 0.026], [s * 0.2, 0.225, 0.07 + f * 0.03]], 0.0095, HORN);
    b.at(`leg${side}`).ball([s * 0.08, 0.48, -0.01], 0.064, SKIN, 0.95, 1.1, 1).limb([s * 0.08, 0.48, -0.01], [s * 0.1, 0.275, 0.07], 0.058, 0.032, SKIN);
    b.at(`shin${side}`).ball([s * 0.1, 0.27, 0.07], 0.034, SKIN).limb([s * 0.1, 0.27, 0.07], [s * 0.1, 0.12, -0.04], 0.033, 0.02, DARK).limb([s * 0.1, 0.125, -0.042], [s * 0.1, 0.025, 0.01], 0.021, 0.019, DARK);
    for (let f = -1; f <= 1; f++) b.limb([s * 0.1, 0.022, 0.005], [s * 0.1 + f * 0.035, 0.018, 0.085], 0.018, 0.012, DARK, 5).horn([[s * 0.1 + f * 0.035, 0.02, 0.08], [s * 0.1 + f * 0.042, 0.006, 0.12]], 0.011, HORN);
    // Small folded wings: bones with skin between them.
    const root: P3 = [s * 0.06, 0.78, -0.1];
    const elbow: P3 = [s * 0.22, 0.98, -0.2];
    const tips: P3[] = [[s * 0.46, 1.06, -0.26], [s * 0.43, 0.8, -0.27], [s * 0.3, 0.64, -0.24]];
    b.at(`wing${side}`).limb(root, elbow, 0.017, 0.012, DARK, 6);
    for (const t of tips) b.limb(elbow, t, 0.0085, 0.003, DARK, 5);
    b.add(new ConeGeometry(0.012, 0.05, 5).translate(s * 0.22, 1.005, -0.2), HORN);
    const dip = (p: P3, q: P3): P3 => [(p[0] + q[0]) / 2 - s * 0.035, (p[1] + q[1]) / 2 + 0.03, (p[2] + q[2]) / 2];
    b.skin([root, elbow, ...tips, dip(tips[0]!, tips[1]!), dip(tips[1]!, tips[2]!), [s * 0.08, 0.6, -0.13]], [[1, 2, 5], [1, 5, 3], [1, 3, 6], [1, 6, 4], [0, 1, 4], [0, 4, 7]], '#46292a');
  }
  b.at('tail').horn([[0, 0.48, -0.1], [0, 0.38, -0.22], [0, 0.3, -0.36], [0.02, 0.33, -0.5], [0.04, 0.42, -0.57]], 0.03, SKIN).add(new ConeGeometry(0.035, 0.09, 4).scale(1, 1, 0.4).rotateX(-0.5).translate(0.045, 0.46, -0.59), HORN);
  return b;
}

const KINDS: Record<FoeId, { frame: Frame; build: () => Body }> = { skeleton: { frame: SKELETON, build: skeleton }, imp: { frame: IMP, build: imp } };
const shapes = new Map<FoeId, BufferGeometry>();

export interface Puppet { mesh: SkinnedMesh; bones: Record<Joint, Bone>; home: Record<Joint, Vector3> }
/** One creature of its own, sharing its shape with others of the kind. */
export function puppet(id: FoeId, material: Material): Puppet {
  const { frame, build } = KINDS[id];
  let geo = shapes.get(id);
  if (!geo) shapes.set(id, (geo = mergeGeometries(build().parts)));
  const bones = {} as Record<Joint, Bone>;
  const home = {} as Record<Joint, Vector3>;
  for (const j of JOINTS) {
    const up = PARENT[j];
    const b = (bones[j] = new Bone());
    b.position.set(...frame[j]);
    if (up) {
      b.position.sub(new Vector3(...frame[up]));
      bones[up].add(b);
    }
    home[j] = b.position.clone();
  }
  const mesh = new SkinnedMesh(geo, material);
  mesh.add(bones.hips);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(JOINTS.map((j) => bones[j])));
  mesh.frustumCulled = false;
  return { mesh, bones, home };
}
