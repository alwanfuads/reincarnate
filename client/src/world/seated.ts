import { damp, lerp, smoothstep } from '@reincarnate/shared';
import { Group, Mesh, MeshLambertMaterial, Vector3, DoubleSide, type Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { teaCup } from './pavilion';
import { Pose, SIDES } from './pose';
import { patchMaterial } from './uniforms';

/** Height of the hips above the floor on a stool. */
const HIPS = 0.55;
/** From the foot of a staff to where its bone holds it, unless the model says otherwise. */
const STAFF = 1.366;

/** Sitting and drinking: legs bent, both hands around a cup. */
export class Seated extends Pose {
  private readonly cup = new Group();
  private weight = 0;
  private readonly t = new Vector3();
  private readonly bowl = new Vector3();

  constructor(root: Object3D) {
    super(root);
    this.cup.visible = false;
    root.add(this.cup);
  }

  /** `sip` runs from 0 to 1 over one drink. Call after the root has been placed. */
  update(on: boolean, tea: boolean, sip: number, dt: number): void {
    this.weight = lerp(this.weight, on ? 1 : 0, damp(on ? 7 : 12, dt));
    const w = this.weight;
    this.cup.visible = tea && w > 0.6;
    if (w < 0.01 || !this.hold(w)) return;
    if (this.cup.children.length === 0) {
      this.cup.add(new Mesh(mergeGeometries(teaCup().map((g) => (g.index ? g.toNonIndexed() : g))),
        patchMaterial(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), { key: 'character' })));
    }
    const at = this.local('hips');
    at.y = lerp(at.y, HIPS, w);
    this.putHips(at);

    for (const [s, x] of SIDES) {
      this.aim(`thigh${s}`, `shin${s}`, this.t.set(x * 0.1, -0.06, 1), w);
      this.aim(`shin${s}`, `foot${s}`, this.t.set(x * 0.02, -1, 0.06), w);
    }

    const lift = smoothstep(0, 0.24, sip) * smoothstep(1, 0.72, sip);
    const head = this.local('head');
    const { bowl } = this;
    bowl.set(0, head.y - 0.34, head.z + 0.27).lerp(this.t.set(head.x, head.y - 0.02, head.z + 0.14), lift);
    // Without tea the hands rest on the thighs.
    if (!tea) for (const [s, x] of SIDES) this.reach(s, this.t.set(x * 0.13, HIPS + 0.1, 0.3), w);
    else for (const [s, x] of SIDES) this.reach(s, this.t.set(bowl.x + x * 0.075, bowl.y - 0.015, bowl.z - 0.055), w);
    // Both hands hold the cup, so a staff stands on the floor at the right, leaning on the shoulder.
    const up = new Vector3(0.1, 1, -0.06).normalize();
    this.putStaff(this.t.set(-0.42, 0.01, 0.16).addScaledVector(up, (this.staff?.userData.down as number | undefined) ?? STAFF), up, w);
    this.cup.position.copy(bowl);
    this.cup.rotation.x = -0.75 * smoothstep(0.24, 0.45, sip) * smoothstep(0.82, 0.66, sip);
    this.cup.updateMatrixWorld(true);
  }

  dispose(): void {
    for (const o of this.cup.children) {
      (o as Mesh).geometry.dispose();
      ((o as Mesh).material as MeshLambertMaterial).dispose();
    }
  }
}
