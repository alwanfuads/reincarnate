import { Quaternion, Vector3, type Object3D } from 'three';

interface Joint {
  node: Object3D;
  parent: Object3D;
  /** Unit direction from this bone to its tip, in local space. */
  axis: Vector3;
  length: number;
  tip: Vector3;
  last: Vector3;
}

const STIFFNESS = 26;
const DRAG = 5.5;
const GRAVITY = 5;
/** Share of the body's own travel that hair and cloth follow without lagging. */
const CARRY = 0.86;
const BODY_RADIUS = 0.135;

/** Secondary motion for every bone whose name starts with `spring`. */
export class SpringBones {
  private readonly joints: Joint[] = [];
  private readonly hips: Object3D | undefined;
  private readonly neck: Object3D | undefined;
  private readonly rootAt = new Vector3(Infinity, 0, 0);
  private readonly at = new Vector3();
  private readonly rest = new Vector3();
  private readonly move = new Vector3();
  private readonly shift = new Vector3();
  private readonly low = new Vector3();
  private readonly high = new Vector3();
  private readonly pq = new Quaternion();
  private readonly turn = new Quaternion();
  private readonly dir = new Vector3();

  constructor(private readonly root: Object3D) {
    this.hips = root.getObjectByName('hips');
    this.neck = root.getObjectByName('neck');
    // Traversal visits parents first, which the solver relies on.
    root.traverse((node) => {
      if (!node.name.startsWith('spring') || !node.parent) return;
      const tail = node.userData.tail as [number, number, number] | undefined;
      const tip = tail ? new Vector3(...tail) : node.children[0]?.position.clone();
      if (!tip || tip.lengthSq() < 1e-8) return;
      const length = tip.length();
      this.joints.push({ node, parent: node.parent, axis: tip.divideScalar(length), length, tip: new Vector3(), last: new Vector3() });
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
    if (this.hips && this.neck) {
      this.low.setFromMatrixPosition(this.hips.matrixWorld);
      this.high.setFromMatrixPosition(this.neck.matrixWorld);
    }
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
    this.rest.copy(axis).applyQuaternion(this.pq).multiplyScalar(length).add(base);
    if (reset) {
      tip.copy(this.rest);
      last.copy(this.rest);
    } else {
      tip.add(this.shift);
      last.add(this.shift);
      const keep = Math.exp(-DRAG * h);
      for (let s = 0; s < steps; s++) {
        this.move.subVectors(tip, last).multiplyScalar(keep);
        last.copy(tip);
        tip.add(this.move).addScaledVector(this.dir.subVectors(this.rest, tip), STIFFNESS * h * h * 4);
        tip.y -= GRAVITY * h * h;
        this.pushOut(tip);
        tip.sub(base).setLength(length).add(base);
      }
    }
    this.dir.subVectors(tip, base).normalize().applyQuaternion(this.pq.invert());
    node.quaternion.copy(this.turn.setFromUnitVectors(axis, this.dir));
    node.updateMatrix();
    node.matrixWorld.multiplyMatrices(j.parent.matrixWorld, node.matrix);
  }

  /** Keeps tips outside a capsule around the torso. */
  private pushOut(p: Vector3): void {
    if (!this.hips) return;
    const line = this.dir.subVectors(this.high, this.low);
    const t = Math.min(1, Math.max(0, this.move.subVectors(p, this.low).dot(line) / Math.max(line.lengthSq(), 1e-6)));
    this.move.subVectors(p, line.multiplyScalar(t).add(this.low));
    const d = this.move.length();
    if (d < BODY_RADIUS && d > 1e-5) p.addScaledVector(this.move, (BODY_RADIUS - d) / d);
  }
}
