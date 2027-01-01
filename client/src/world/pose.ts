import { clamp } from '@reincarnate/shared';
import { Quaternion, Vector3, type Object3D } from 'three';

const BONES = ['hips', 'spine', 'head', 'handL', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'upperArmL', 'foreArmL', 'upperArmR', 'foreArmR'] as const;
export type BoneName = (typeof BONES)[number];
export const SIDES = [['L', 1], ['R', -1]] as const;

/** Puts limbs somewhere on top of whatever clip is playing. All places and directions are in the character's own space. */
export abstract class Pose {
  protected readonly bones = new Map<string, Object3D>();
  /** A staff that is always carried; busy hands have to put it somewhere. */
  protected readonly staff: Object3D | undefined;
  /** A sword in the fist goes away while the hands do something else. */
  private readonly sword: Object3D | undefined;
  protected readonly facing = new Quaternion();
  private readonly saved: [Object3D, Quaternion, Vector3][] = [];
  private size = 0;
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly q = new Quaternion();
  private readonly qp = new Quaternion();

  constructor(protected readonly root: Object3D) {
    for (const n of BONES) {
      const o = root.getObjectByName(n);
      if (o) this.bones.set(n, o);
    }
    this.staff = root.getObjectByName('staff');
    this.sword = root.getObjectByName('sword');
  }

  /** Gives the bones back to the animation, which only writes what it changes. */
  undo(): void {
    for (const [o, q, p] of this.saved) {
      o.quaternion.copy(q);
      o.position.copy(p);
    }
    if (this.size) this.sword!.scale.setScalar(this.size);
    this.size = 0;
    this.saved.length = 0;
  }

  /** Remembers the animation's pose. False when the skeleton lacks something. */
  protected hold(w = 1): boolean {
    if (this.bones.size < BONES.length) return false;
    if (this.sword) {
      this.size = this.sword.scale.x;
      this.sword.scale.setScalar(Math.max(0.001, this.size * (1 - w)));
    }
    for (const o of this.staff ? [...this.bones.values(), this.staff] : this.bones.values()) this.saved.push([o, o.quaternion.clone(), o.position.clone()]);
    this.root.getWorldQuaternion(this.facing);
    return true;
  }

  protected local(bone: BoneName): Vector3 {
    return this.root.worldToLocal(this.bones.get(bone)!.getWorldPosition(new Vector3()));
  }

  protected putHips(at: Vector3): void {
    const hips = this.bones.get('hips')!;
    hips.position.copy(hips.parent!.worldToLocal(this.root.localToWorld(at)));
    hips.updateMatrixWorld(true);
  }

  /** Stands the staff with its bone at `at`, pointing `up`. */
  protected putStaff(at: Vector3, up: Vector3, w: number): void {
    const { staff } = this;
    if (!staff) return;
    const hand = staff.parent!;
    hand.updateWorldMatrix(true, false);
    staff.position.lerp(hand.worldToLocal(this.root.localToWorld(at)), w);
    this.q.setFromUnitVectors(this.b.set(0, 1, 0), up.normalize()).premultiply(this.facing).premultiply(hand.getWorldQuaternion(this.qp).invert());
    staff.quaternion.slerp(this.q, w);
    staff.updateMatrixWorld(true);
  }

  /** Turns a bone about one of the character's axes. */
  protected turn(bone: BoneName, axis: Vector3, angle: number): void {
    const o = this.bones.get(bone)!;
    this.q.setFromAxisAngle(this.b.copy(axis).applyQuaternion(this.facing), angle);
    this.twist(o, 1);
  }

  /** Turns a bone so that its child lies in direction `dir`. */
  protected aim(bone: BoneName, child: BoneName, dir: Vector3, w: number): void {
    const o = this.bones.get(bone)!;
    const from = o.getWorldPosition(this.a);
    const now = this.bones.get(child)!.getWorldPosition(this.b).sub(from).normalize();
    this.q.setFromUnitVectors(now, dir.normalize().applyQuaternion(this.facing));
    this.twist(o, w);
  }

  /** Applies the world turn in `q`, expressed in the parent's space. */
  private twist(o: Object3D, w: number): void {
    const p = o.parent!.getWorldQuaternion(this.qp);
    const turned = p.clone().invert().multiply(this.q).multiply(p).multiply(o.quaternion);
    o.quaternion.slerp(turned, w);
    o.updateMatrixWorld(true);
  }

  /** Bends a limb of two bones so that its end arrives at `to`; the joint points towards `pole`. */
  protected limb(upper: BoneName, lower: BoneName, end: BoneName, to: Vector3, pole: Vector3, w: number): void {
    const from = this.local(upper);
    const joint = this.local(lower);
    const first = from.distanceTo(joint);
    const second = joint.distanceTo(this.local(end));
    const dir = to.clone().sub(from);
    const d = clamp(dir.length(), Math.abs(first - second) + 0.01, first + second - 0.005);
    dir.normalize();
    const along = (first * first + d * d - second * second) / (2 * d);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const bend = dir.clone().multiplyScalar(along).addScaledVector(pole, Math.sqrt(Math.max(0, first * first - along * along)));
    const rest = dir.multiplyScalar(d).sub(bend);
    this.aim(upper, lower, bend, w);
    this.aim(lower, end, rest, w);
  }

  /** An arm towards a point, elbow low and a little out. */
  protected reach(side: 'L' | 'R', wrist: Vector3, w: number): void {
    this.limb(`upperArm${side}`, `foreArm${side}`, `hand${side}`, wrist, new Vector3((side === 'L' ? 1 : -1) * 0.45, -1, -0.25), w);
  }
}
