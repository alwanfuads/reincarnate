import { Matrix4, Quaternion, Vector3, type Object3D, type Skeleton } from 'three';

interface Joint {
  node: Object3D;
  parent: Object3D;
  /** Unit direction from this bone to its tip, in local space. */
  axis: Vector3;
  length: number;
  tip: Vector3;
  last: Vector3;
  /** Hangs by its own weight instead of following the limb it is attached to. */
  hangs: boolean;
  hair: boolean;
  /** Largest angle between the link and its rest. */
  swing: number;
  /** Distance to keep from the centre line of every capsule. */
  room: number[];
}
interface Capsule { from: Object3D; to: Object3D; radius: number; a: Vector3; b: Vector3 }

const STIFFNESS = 26;
const DRAG = 5.5;
/** Heavy cloth settles faster than hair. */
const SLEEVE_DRAG = 11;
const SLEEVE_STIFFNESS = 46;
const GRAVITY = 5;
/** Share of the body's own travel that hair and cloth follow without lagging. */
const CARRY = 0.86;
/** Torso, thighs and shins, which hair and cloth must not enter. */
const CAPSULES = [['hips', 'neck', 0.135], ['thighL', 'shinL', 0.095], ['thighR', 'shinR', 0.095], ['shinL', 'footL', 0.065], ['shinR', 'footR', 0.065]] as const;
/** Extra room for wide sleeves: they are thicker than their centre line, and a skirt covers the thighs. */
const SLEEVE = 0.04;
const SKIRT = 0.085;
/** Hair keeps at most this much more distance than the limb is thick, to leave room for its strands. */
const STRANDS = 0.03;
/** Largest correction per step; a kicking leg pushes hair aside instead of folding it. */
const PUSH = 0.025;
/** Hair floats this much further behind the torso than it was sculpted, clear of the swinging arms. */
const BEHIND = 0.03;
/** How much hair follows the line of the back rather than the head. */
const ALONG = 0.7;
/** How far behind the chest an elbow or hand may be before the hair makes way, metres. */
const ELBOW = 0.1;
/** Largest turn of one link towards straight down, radians. */
const HANG = 1.15;
/** Largest swing of a link of hair, a braid or a cape away from where it rests, radians: it flies, but never over the face. */
const SWING = 0.8;

/** Secondary motion for every bone whose name starts with `spring`. */
export class SpringBones {
  private readonly joints: Joint[] = [];
  private readonly capsules: Capsule[] = [];
  private readonly rootTurn = new Quaternion();
  private readonly back = new Vector3();
  private readonly arms: Object3D[] = [];
  private lift = 0;
  private readonly chestTurn = new Quaternion();
  private readonly chest: Object3D | undefined;
  private readonly want = new Vector3();
  private readonly rootAt = new Vector3(Infinity, 0, 0);
  private readonly at = new Vector3();
  private readonly rest = new Vector3();
  private readonly move = new Vector3();
  private readonly shift = new Vector3();
  private readonly line = new Vector3();
  private readonly pq = new Quaternion();
  private readonly turn = new Quaternion();
  private readonly still = new Quaternion();
  private readonly dir = new Vector3();

  constructor(private readonly root: Object3D, skeleton?: Skeleton) {
    for (const [a, b, radius] of CAPSULES) {
      const from = root.getObjectByName(a);
      const to = root.getObjectByName(b);
      if (from && to) this.capsules.push({ from, to, radius, a: new Vector3(), b: new Vector3() });
    }
    this.chest = root.getObjectByName('chest');
    for (const n of ['foreArmL', 'foreArmR', 'handL', 'handR']) {
      const arm = root.getObjectByName(n);
      if (arm) this.arms.push(arm);
    }
    // Traversal visits parents first, which the solver relies on.
    root.traverse((node) => {
      if (!node.name.startsWith('spring') || !node.parent) return;
      const tail = node.userData.tail as [number, number, number] | undefined;
      const tip = tail ? new Vector3(...tail) : node.children[0]?.position.clone();
      if (!tip || tip.lengthSq() < 1e-8) return;
      const length = tip.length();
      const braid = node.name.includes('braid');
      const hangs = braid || node.name.includes('sleeve');
      const hair = /hair|ribbon/.test(node.name);
      const robe = /robe|panel/.test(node.name);
      // Strands are thicker than their chain: keep the distance the sculpted pose has, as far as possible.
      const bound = (name: string) => {
        const k = skeleton?.bones.findIndex((b) => b.name === name) ?? -1;
        return k < 0 ? undefined : new Matrix4().copy(skeleton!.boneInverses[k]!).invert();
      };
      const mine = bound(node.name);
      const end = mine && tip.clone().applyMatrix4(mine);
      const room = this.capsules.map((c) => {
        if (hangs && !braid) return c.radius + (c.from.name.startsWith('thigh') ? SKIRT : SLEEVE);
        if (!hair && !braid && !robe) return c.radius;
        const a = bound(c.from.name);
        const b = bound(c.to.name);
        if (!end || !a || !b) return c.radius;
        const from = new Vector3().setFromMatrixPosition(a);
        const line = new Vector3().setFromMatrixPosition(b).sub(from);
        const t = Math.min(1, Math.max(0, end.clone().sub(from).dot(line) / line.lengthSq()));
        const was = end.distanceTo(from.addScaledVector(line, t));
        // A long robe keeps the distance from the legs that it was cut with, so that knees and heels lift it.
        if (robe) return Math.max(c.radius, Math.min(was, c.radius + 0.15));
        if (braid) return Math.max(c.radius, Math.min(was, 0.2));
        return c.from.name === 'hips' ? Math.max(c.radius, Math.min(was + BEHIND, 0.36)) : Math.max(c.radius, Math.min(was, c.radius + STRANDS));
      });
      this.joints.push({ node, parent: node.parent, axis: tip.divideScalar(length), length, tip: new Vector3(), last: new Vector3(), hangs, hair, swing: hair || braid || node.name.includes('cape') ? SWING : Math.PI, room });
    });
  }

  /** Call after animation and `updateMatrixWorld`. */
  update(dt: number): void {
    const here = this.at.setFromMatrixPosition(this.root.matrixWorld);
    this.shift.subVectors(here, this.rootAt);
    // First frame, or a teleport: start from rest instead of whipping across the map.
    const reset = !(this.shift.lengthSq() < 9);
    this.shift.multiplyScalar(CARRY);
    this.rootAt.copy(here);
    for (const c of this.capsules) {
      c.a.setFromMatrixPosition(c.from.matrixWorld);
      c.b.setFromMatrixPosition(c.to.matrixWorld);
    }
    this.root.getWorldQuaternion(this.rootTurn);
    this.chestTurn.copy(this.chest?.getWorldQuaternion(this.pq) ?? this.rootTurn);
    this.back.set(0, 0, -1).applyQuaternion(this.chestTurn);
    // Elbows that swing back lift the hair, so that arms pass in front of it.
    let lift = 0;
    for (const arm of this.arms) {
      if (this.chest) lift = Math.max(lift, this.dir.setFromMatrixPosition(arm.matrixWorld).sub(this.want.setFromMatrixPosition(this.chest.matrixWorld)).dot(this.back) - ELBOW);
    }
    this.lift += (Math.min(0.1, lift) - this.lift) * (1 - Math.exp(-7 * dt));
    const steps = Math.max(1, Math.min(4, Math.round(dt * 60)));
    const h = Math.min(dt / steps, 1 / 40);
    for (const j of this.joints) this.solve(j, h, steps, reset);
  }

  private solve(j: Joint, h: number, steps: number, reset: boolean): void {
    const { node, axis, length, tip, last } = j;
    // Recompute from the parent, which this pass may have just turned.
    node.quaternion.identity();
    node.updateMatrix();
    node.matrixWorld.multiplyMatrices(j.parent.matrixWorld, node.matrix);
    const base = this.at.setFromMatrixPosition(node.matrixWorld);
    this.pq.setFromRotationMatrix(node.matrixWorld);
    this.rest.copy(axis).applyQuaternion(this.pq);
    if (j.hangs) {
      // Cloth links are bound unrotated, so their axis is also their natural fall in model space.
      this.want.copy(axis).applyQuaternion(this.rootTurn);
      const angle = this.rest.angleTo(this.want);
      if (angle > 1e-3) this.rest.lerp(this.want, Math.min(1, HANG / angle)).normalize();
    }
    if (j.hair) {
      // Hair lies along the back even when the head is raised or turned.
      this.want.copy(axis).applyQuaternion(this.chestTurn);
      this.rest.lerp(this.want, ALONG).normalize();
    }
    this.rest.multiplyScalar(length).add(base);
    if (reset) {
      tip.copy(this.rest);
      last.copy(this.rest);
    } else {
      tip.add(this.shift);
      last.add(this.shift);
      const keep = Math.exp(-(j.hangs ? SLEEVE_DRAG : DRAG) * h);
      const pull = (j.hangs ? SLEEVE_STIFFNESS : STIFFNESS) * h * h * 4;
      for (let s = 0; s < steps; s++) {
        this.move.subVectors(tip, last).multiplyScalar(keep);
        last.copy(tip);
        tip.add(this.move).addScaledVector(this.dir.subVectors(this.rest, tip), pull);
        tip.y -= GRAVITY * h * h;
        this.pushOut(tip, last, j);
        tip.sub(base).setLength(length).add(base);
      }
    }
    this.dir.subVectors(tip, base).normalize();
    if (j.swing < Math.PI) {
      const out = this.dir.angleTo(this.want.subVectors(this.rest, base).normalize());
      if (out > j.swing) {
        // Back onto the cone, and no faster than the rest moves, or it would stick there.
        this.turn.setFromUnitVectors(this.want, this.dir);
        this.dir.copy(this.want).applyQuaternion(this.still.identity().slerp(this.turn, j.swing / out));
        this.move.copy(this.dir).multiplyScalar(length).add(base).sub(tip);
        tip.add(this.move);
        last.add(this.move);
      }
    }
    this.dir.applyQuaternion(this.pq.invert());
    node.quaternion.copy(this.turn.setFromUnitVectors(axis, this.dir));
    node.updateMatrix();
    node.matrixWorld.multiplyMatrices(j.parent.matrixWorld, node.matrix);
  }

  /** Keeps tips outside the body. */
  private pushOut(p: Vector3, last: Vector3, j: Joint): void {
    for (let k = 0; k < this.capsules.length; k++) {
      const c = this.capsules[k]!;
      const line = this.line.subVectors(c.b, c.a);
      const t = Math.min(1, Math.max(0, this.dir.subVectors(p, c.a).dot(line) / Math.max(line.lengthSq(), 1e-6)));
      this.dir.subVectors(p, line.multiplyScalar(t).add(c.a));
      const d = this.dir.length();
      const r = j.room[k]! + (j.hair && k === 0 ? this.lift : 0);
      if (d >= r || d < 1e-5) continue;
      this.dir.divideScalar(d);
      if (j.hair) {
        // Long hair belongs on the back, also while swimming or leaning.
        if (k === 0) this.dir.addScaledVector(this.back, 0.9).normalize();
        this.dir.multiplyScalar(Math.min(PUSH, r - d));
      } else this.dir.multiplyScalar(r - d);
      p.add(this.dir);
      last.add(this.dir);
    }
  }
}
