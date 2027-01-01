import { damp, lerp, smoothstep } from '@reincarnate/shared';
import { Matrix4, Mesh, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';
import { Pose, SIDES } from './pose';

/** What the hands are doing: swinging at a trunk, at a rock, hammering, or picking something up at some height. */
export type Task = 'chop' | 'mine' | 'hammer' | 'pick' | 'pluck';
/** Share of one blow at which it lands. */
export const IMPACT = 0.55;

interface Swing { raised: [Vector3, Vector3]; struck: [Vector3, Vector3]; lean: number; twist: number; left: boolean }
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
/** Place of the right hand and direction of the handle, before and at the blow. Right is -x, ahead is +z. */
const SWINGS: Record<'chop' | 'mine' | 'hammer', Swing> = {
  chop: { raised: [v(-0.34, 1.3, 0.1), v(-0.55, 0.75, -0.4)], struck: [v(-0.06, 1.0, 0.44), v(0.2, 0.05, 1)], lean: 0.2, twist: 0.5, left: true },
  mine: { raised: [v(-0.14, 1.52, 0.12), v(-0.1, 0.75, -0.65)], struck: [v(-0.05, 0.84, 0.46), v(0, -0.35, 0.95)], lean: 0.42, twist: 0.1, left: true },
  hammer: { raised: [v(-0.24, 1.3, 0.26), v(-0.1, 0.95, -0.1)], struck: [v(-0.16, 1.02, 0.44), v(0.05, 0.1, 1)], lean: 0.14, twist: 0.12, left: false },
};
const X = v(1, 0, 0);
const Y = v(0, 1, 0);

/** Work, posed on top of whatever clip is playing. */
export class Labour extends Pose {
  private weight = 0;
  private task: Task = 'pick';
  private tool: Mesh | null = null;
  private readonly hand = new Vector3();
  private readonly dir = new Vector3();
  private readonly m = new Matrix4();

  constructor(root: Object3D) { super(root); }

  /** Puts a tool into the hands: its handle runs up +y from the grip, its edge looks along +z. */
  take(geo: BufferGeometry | null, material: Material): void {
    this.tool?.removeFromParent();
    this.tool = null;
    if (!geo) return;
    this.tool = new Mesh(geo, material);
    this.tool.castShadow = true;
    this.tool.frustumCulled = false;
    this.tool.visible = false;
    this.root.add(this.tool);
  }

  /** `k` runs from 0 to 1 over one blow; null when the hands are free. `low` is the height to reach for. */
  update(task: Task | null, k: number, low: number, dt: number): void {
    if (task) this.task = task;
    this.weight = lerp(this.weight, task ? 1 : 0, damp(task ? 12 : 9, dt));
    const w = this.weight;
    const swings = this.task !== 'pick' && this.task !== 'pluck';
    if (this.tool) this.tool.visible = swings && w > 0.35;
    if (w < 0.01 || !this.hold(w)) return;
    if (!swings) this.stoop(low, smoothstep(0, 0.4, k) * smoothstep(1, 0.62, k) * w, w);
    else this.swing(SWINGS[this.task as keyof typeof SWINGS], k, w);
    // Slung across the back, out of the way.
    if (this.staff) this.putStaff(v(-0.08, this.local('spine').y + 0.18, -0.2), v(0.42, 1, -0.05), w);
  }

  private swing(s: Swing, k: number, w: number): void {
    // Lifting takes its time, the blow itself is quick, then the tool rests in the cut for a moment.
    const up = smoothstep(0.02, 0.36, k) * (1 - Math.min(1, Math.max(0, (k - 0.42) / (IMPACT - 0.42))) ** 2);
    const rest = 1 - up;
    this.plant(0.05 + 0.07 * rest, 0.1, w);
    this.turn('spine', X, (s.lean * rest - 0.08 * up) * w);
    this.turn('spine', Y, (-s.twist * up + s.twist * 0.35 * rest) * w);
    const { hand, dir } = this;
    hand.copy(s.struck[0]).lerp(s.raised[0], up);
    // The tool swings through an arc around the shoulder rather than along a line.
    hand.z += Math.sin(up * Math.PI) * 0.12;
    dir.copy(s.struck[1]).normalize().lerp(this.hand.clone().set(0, 0.9, 0.5), Math.sin(up * Math.PI) * 0.5).lerp(s.raised[1].clone().normalize(), up).normalize();
    this.reach('R', hand.clone(), w);
    if (s.left) this.reach('L', hand.clone().addScaledVector(dir, -0.2), w);
    if (!this.tool) return;
    const at = this.local('handR');
    this.tool.position.copy(at).addScaledVector(dir, -0.02);
    // The handle follows `dir`; the edge faces the way it travels: ahead and down.
    const edge = v(0.55 * (s.twist > 0.3 ? 1 : 0), -1, 0.2).addScaledVector(dir, -v(0.55 * (s.twist > 0.3 ? 1 : 0), -1, 0.2).dot(dir)).normalize();
    const side = dir.clone().cross(edge);
    this.tool.quaternion.setFromRotationMatrix(this.m.makeBasis(side, dir, edge));
    this.tool.updateMatrixWorld(true);
  }

  /** Bends the knees and takes something from height `low`. */
  private stoop(low: number, k: number, w: number): void {
    const deep = Math.max(0, Math.min(1, (0.95 - low) / 0.95));
    this.plant(0.36 * deep * k, 0.16 * k, w);
    this.turn('spine', X, 0.85 * deep * k);
    const from = this.local('handR');
    this.reach('R', from.lerp(v(-0.1, Math.max(0.1, low), 0.5), k), Math.min(1, k * 1.5));
  }

  /** Lowers the hips while the feet stay where they are, one of them a little ahead. */
  private plant(drop: number, step: number, w: number): void {
    const feet = SIDES.map(([s, x]) => [s, this.local(`foot${s}`).add(v(0, 0, x * step * w))] as const);
    const hips = this.local('hips');
    hips.y -= drop * w;
    this.putHips(hips);
    for (const [s, at] of feet) this.limb(`thigh${s}`, `shin${s}`, `foot${s}`, at, v(s === 'L' ? 0.12 : -0.12, 0.1, 1), 1);
  }
}
