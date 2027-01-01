import { Quaternion, Vector3, type Object3D } from 'three';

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
/** Largest turn of one link towards straight down, radians. */
const HANG = 1.15;

/** Secondary motion for every bone whose name starts with `spring`. */
export class SpringBones {
  private readonly joints: Joint[] = [];
  private readonly capsules: Capsule[] = [];
  private readonly rootTurn = new Quaternion();
  private readonly want = new Vector3();
  private readonly rootAt = new Vector3(Infinity, 0, 0);
  private readonly at = new Vector3();
  private readonly rest = new Vector3();
  private readonly move = new Vector3();
  private readonly shift = new Vector3();
  private readonly line = new Vector3();
  private readonly pq = new Quaternion();
  private readonly turn = new Quaternion();
  private readonly dir = new Vector3();

  constructor(private readonly root: Object3D) {
    for (const [a, b, radius] of CAPSULES) {
      const from = root.getObjectByName(a);
      const to = root.getObjectByName(b);
      if (from && to) this.capsules.push({ from, to, radius, a: new Vector3(), b: new Vector3() });
    }
    // Traversal visits parents first, which the solver relies on.
    root.traverse((node) => {
      if (!node.name.startsWith('spring') || !node.parent) return;
      const tail = node.userData.tail as [number, number, number] | undefined;
      const tip = tail ? new Vector3(...tail) : node.children[0]?.position.clone();
      if (!tip || tip.lengthSq() < 1e-8) return;
      const length = tip.length();
      this.joints.push({ node, parent: node.parent, axis: tip.divideScalar(length), length, tip: new Vector3(), last: new Vector3(), hangs: node.name.includes('sleeve') });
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
        this.pushOut(tip, j.hangs ? SLEEVE : 0);
        tip.sub(base).setLength(length).add(base);
      }
    }
    this.dir.subVectors(tip, base).normalize().applyQuaternion(this.pq.invert());
    node.quaternion.copy(this.turn.setFromUnitVectors(axis, this.dir));
    node.updateMatrix();
    node.matrixWorld.multiplyMatrices(j.parent.matrixWorld, node.matrix);
  }

  /** Keeps tips outside the body. */
  private pushOut(p: Vector3, room: number): void {
    for (const c of this.capsules) {
      const line = this.line.subVectors(c.b, c.a);
      const t = Math.min(1, Math.max(0, this.dir.subVectors(p, c.a).dot(line) / Math.max(line.lengthSq(), 1e-6)));
      this.dir.subVectors(p, line.multiplyScalar(t).add(c.a));
      const d = this.dir.length();
      const r = c.radius + (room && c.from.name.startsWith('thigh') ? SKIRT : room);
      if (d < r && d > 1e-5) p.addScaledVector(this.dir, (r - d) / d);
    }
  }
}
