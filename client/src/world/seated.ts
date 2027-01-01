import { clamp, damp, lerp, smoothstep } from '@reincarnate/shared';
import { Group, Mesh, MeshLambertMaterial, Quaternion, Vector3, DoubleSide, type Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { teaCup } from './pavilion';
import { patchMaterial } from './uniforms';

/** Height of the hips above the floor on a stool. */
const HIPS = 0.55;
/** From the foot of a staff to where its bone holds it. */
const STAFF = 1.366;
const SIDES = [['L', 1], ['R', -1]] as const;

/** Sitting and drinking, posed on top of whatever clip is playing: legs bent, both hands around a cup. */
export class Seated {
  private readonly bones = new Map<string, Object3D>();
  private readonly saved: [Object3D, Quaternion, Vector3][] = [];
  private readonly staff: Object3D | undefined;
  private readonly cup = new Group();
  private weight = 0;
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly c = new Vector3();
  private readonly t = new Vector3();
  private readonly bowl = new Vector3();
  private readonly q = new Quaternion();
  private readonly qp = new Quaternion();
  private readonly facing = new Quaternion();

  constructor(private readonly root: Object3D) {
    for (const n of ['hips', 'head', 'handL', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'upperArmL', 'foreArmL', 'upperArmR', 'foreArmR']) {
      const o = root.getObjectByName(n);
      if (o) this.bones.set(n, o);
    }
    this.staff = root.getObjectByName('staff');
    this.cup.visible = false;
    root.add(this.cup);
  }

  /** Gives the bones back to the animation, which only writes what it changes. */
  undo(): void {
    for (const [o, q, p] of this.saved) {
      o.quaternion.copy(q);
      o.position.copy(p);
    }
    this.saved.length = 0;
  }

  /** `sip` runs from 0 to 1 over one drink. Call after the root has been placed. */
  update(on: boolean, sip: number, dt: number): void {
    this.weight = lerp(this.weight, on ? 1 : 0, damp(on ? 7 : 12, dt));
    const w = this.weight;
    this.cup.visible = w > 0.6;
    if (w < 0.01 || this.bones.size < 14) return;
    for (const o of this.bones.values()) this.saved.push([o, o.quaternion.clone(), o.position.clone()]);
    if (this.staff) this.saved.push([this.staff, this.staff.quaternion.clone(), this.staff.position.clone()]);
    if (this.cup.children.length === 0) {
      this.cup.add(new Mesh(mergeGeometries(teaCup().map((g) => (g.index ? g.toNonIndexed() : g))),
        patchMaterial(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), { key: 'character' })));
    }
    const { root } = this;
    root.getWorldQuaternion(this.facing);
    const hips = this.bones.get('hips')!;
    const at = root.worldToLocal(hips.getWorldPosition(this.a));
    at.y = lerp(at.y, HIPS, w);
    hips.position.copy(hips.parent!.worldToLocal(root.localToWorld(at)));
    hips.updateMatrixWorld(true);

    for (const [s, x] of SIDES) {
      this.aim(`thigh${s}`, `shin${s}`, this.t.set(x * 0.1, -0.06, 1), w);
      this.aim(`shin${s}`, `foot${s}`, this.t.set(x * 0.02, -1, 0.06), w);
    }

    const lift = smoothstep(0, 0.24, sip) * smoothstep(1, 0.72, sip);
    const head = root.worldToLocal(this.bones.get('head')!.getWorldPosition(this.a));
    const { bowl } = this;
    bowl.set(0, head.y - 0.34, head.z + 0.27).lerp(this.b.set(head.x, head.y - 0.02, head.z + 0.14), lift);
    for (const [s, x] of SIDES) this.reach(s, this.c.set(bowl.x + x * 0.075, bowl.y - 0.015, bowl.z - 0.055), x, w);
    if (this.staff) this.lean(this.staff, w);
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

  /** Both hands hold the cup, so a staff stands on the floor at the right, leaning on the shoulder. */
  private lean(staff: Object3D, w: number): void {
    const up = this.t.set(0.1, 1, -0.06).normalize();
    const at = this.c.set(-0.42, 0.01, 0.16).addScaledVector(up, STAFF);
    const hand = staff.parent!;
    hand.updateWorldMatrix(true, false);
    staff.position.lerp(hand.worldToLocal(this.root.localToWorld(at)), w);
    this.q.setFromUnitVectors(this.b.set(0, 1, 0), up).premultiply(this.facing).premultiply(hand.getWorldQuaternion(this.qp).invert());
    staff.quaternion.slerp(this.q, w);
    staff.updateMatrixWorld(true);
  }

  /** Turns a bone so that its child lies in direction `dir`, given in the character's own space. */
  private aim(bone: string, child: string, dir: Vector3, w: number): void {
    const o = this.bones.get(bone)!;
    const from = o.getWorldPosition(this.a);
    const now = this.bones.get(child)!.getWorldPosition(this.b).sub(from).normalize();
    this.q.setFromUnitVectors(now, dir.normalize().applyQuaternion(this.facing));
    // World turn, expressed in the parent's space.
    const p = o.parent!.getWorldQuaternion(this.qp);
    const turned = p.clone().invert().multiply(this.q).multiply(p).multiply(o.quaternion);
    o.quaternion.slerp(turned, w);
    o.updateMatrixWorld(true);
  }

  /** Two-bone reach: puts the wrist at a point in the character's space, elbow low and a little out. */
  private reach(s: string, wrist: Vector3, x: number, w: number): void {
    const { root } = this;
    const local = (n: string) => root.worldToLocal(this.bones.get(n)!.getWorldPosition(new Vector3()));
    const shoulder = local(`upperArm${s}`);
    const elbow = local(`foreArm${s}`);
    const upper = shoulder.distanceTo(elbow);
    const fore = elbow.distanceTo(local(`hand${s}`));
    const to = wrist.clone().sub(shoulder);
    const d = clamp(to.length(), Math.abs(upper - fore) + 0.01, upper + fore - 0.005);
    to.normalize();
    const along = (upper * upper + d * d - fore * fore) / (2 * d);
    const pole = new Vector3(x * 0.45, -1, -0.25);
    pole.addScaledVector(to, -pole.dot(to)).normalize();
    const bend = to.clone().multiplyScalar(along).addScaledVector(pole, Math.sqrt(Math.max(0, upper * upper - along * along)));
    const fore3 = to.multiplyScalar(d).sub(bend);
    this.aim(`upperArm${s}`, `foreArm${s}`, bend, w);
    this.aim(`foreArm${s}`, `hand${s}`, fore3, w);
  }
}
