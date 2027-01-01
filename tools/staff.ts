import { Quaternion, Vector3 } from 'three';
import { armDir, ease, pose, type Limbs, type Pose } from './clips.ts';
import type { HeroDef } from './heroes.ts';

/**
 * Moves with a staff. The staff is placed first; both hands then find it. Standing at rest is
 * exactly the pose the character was sculpted in.
 */
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const D = Math.PI / 180;
const UP = v(0, 1, 0);
const about = (axis: Vector3, deg: number) => new Quaternion().setFromAxisAngle(axis, deg * D);
const mul = (...q: Quaternion[]) => q.reduce((a, b) => a.multiply(b), new Quaternion());
type Triple = [number, number, number];
type Side = 'L' | 'R';
const SIGN = { L: 1, R: -1 } as const;

/** Where the staff is: its middle and the direction towards its upper end. */
class Rod {
  readonly at: Vector3;
  readonly turn: Quaternion;
  readonly dir: Vector3;
  constructor(at: Vector3, turn: Quaternion) {
    this.at = at;
    this.turn = turn;
    this.dir = UP.clone().applyQuaternion(turn);
  }
}
/** Hands on the staff, in metres from its middle; `hold` is how firmly the left one grips. */
interface Grip { r: number; l: number; hold: number }

/** The hero that is being posed. */
export class Wielder {
  readonly half: number;
  /** The sculpted stance. */
  readonly rest: Pose;
  readonly restRod: Rod;
  readonly restLeft: Vector3;
  /** Where the sculpted right hand holds the staff, from its middle. */
  readonly restGrip: number;
  /** Highest place on the staff for a hand; above it may be an ornament. */
  readonly high: number;
  /** A short staff, carried clear of the ground instead of walked with. */
  readonly short: boolean;
  /** Largest distance between a hand and the staff it should hold. */
  miss = 0;
  private readonly turn: Record<string, Quaternion> = {};
  private readonly hinge: Record<string, Vector3> = {};
  private readonly length: Record<Side, [number, number]>;
  private readonly grip: Record<Side, { at: Vector3; along: Vector3 }>;
  private readonly curl: Vector3;

  private readonly h: HeroDef;
  /** Height of the pelvis in the neutral stance. */
  readonly stand: number;

  constructor(h: HeroDef, hipsY: number) {
    this.h = h;
    this.stand = hipsY;
    const j = h.joints;
    const staff = h.staff!;
    this.half = staff.top.distanceTo(staff.foot) / 2;
    const fit = (from: Vector3, a: Vector3, b: Vector3) => new Quaternion().setFromUnitVectors(from, b.clone().sub(a).normalize());
    const q: Record<string, Quaternion> = {};
    for (const b of ['hips', 'spine', 'chest', 'neck', 'head']) q[b] = new Quaternion();
    const t = this.turn;
    for (const s of ['L', 'R'] as const) {
      const dir = armDir(SIGN[s]);
      t[`u${s}`] = fit(dir, j[`upperArm${s}`], j[`foreArm${s}`]);
      t[`f${s}`] = fit(dir, j[`foreArm${s}`], j[`hand${s}`]);
      q[`upperArm${s}`] = t[`u${s}`]!.clone();
      q[`foreArm${s}`] = mul(t[`u${s}`]!.clone().invert(), t[`f${s}`]!);
      q[`hand${s}`] = new Quaternion();
      // The elbow bends about the axis it was sculpted with.
      const n = j[`foreArm${s}`].clone().sub(j[`upperArm${s}`]).cross(j[`hand${s}`].clone().sub(j[`foreArm${s}`])).normalize();
      this.hinge[`u${s}`] = n.clone().applyQuaternion(t[`u${s}`]!.clone().invert());
      this.hinge[`f${s}`] = n.clone().applyQuaternion(t[`f${s}`]!.clone().invert());
      const down = v(0, -1, 0);
      const thigh = fit(down, j[`thigh${s}`], j[`shin${s}`]);
      const shin = fit(down, j[`shin${s}`], j[`foot${s}`]);
      const toe = j[`toe${s}`].clone().sub(j[`foot${s}`]);
      const foot = mul(about(UP, Math.atan2(toe.x, toe.z) / D), about(v(1), h.footPitch?.[s] ?? 0));
      q[`thigh${s}`] = thigh;
      q[`shin${s}`] = mul(thigh.clone().invert(), shin);
      q[`foot${s}`] = mul(shin.clone().invert(), foot);
    }
    this.rest = { q, hips: v(0, j.hips.y - hipsY, 0) };
    this.length = {
      L: [j.upperArmL.distanceTo(j.foreArmL), j.foreArmL.distanceTo(j.handL)], R: [j.upperArmR.distanceTo(j.foreArmR), j.foreArmR.distanceTo(j.handR)],
    };
    const shift = v(j.hips.x, 0, j.hips.z);
    this.restRod = new Rod(staff.top.clone().lerp(staff.foot, 0.5).sub(shift), new Quaternion().setFromUnitVectors(UP, staff.top.clone().sub(staff.foot).normalize()));
    this.restLeft = j.handL.clone().sub(j.chest);
    const local = (s: Side, at: Vector3, along: Vector3) => {
      const back = t[`f${s}`]!.clone().invert();
      return { at: at.clone().sub(j[`hand${s}`]).applyQuaternion(back), along: along.clone().normalize().applyQuaternion(back) };
    };
    const axis = this.restRod.dir;
    this.restGrip = staff.grip.clone().sub(staff.foot).dot(axis) - this.half;
    this.short = this.half < 0.8;
    this.high = this.short ? this.restGrip + 0.1 : this.half;
    const held = staff.foot.clone().addScaledVector(axis, staff.grip.clone().sub(staff.foot).dot(axis));
    this.grip = { R: local('R', held, axis), L: local('L', h.fist!.grip, h.fist!.along) };
    const fingers = j.fingersL.clone().sub(h.fist!.knuckles).normalize();
    this.curl = fingers.cross(h.fist!.grip.clone().sub(h.fist!.knuckles)).normalize().applyQuaternion(t.fL!.clone().invert());
  }

  /** Places of the joints above the pelvis. */
  private torso(p: Pose): { chest: Vector3; turn: Quaternion; shoulder: Record<Side, Vector3> } {
    const j = this.h.joints;
    const at = v(0, this.stand, 0).add(p.hips);
    const turn = p.q.hips!.clone();
    at.add(j.spine.clone().sub(j.hips).applyQuaternion(turn));
    turn.multiply(p.q.spine!);
    at.add(j.chest.clone().sub(j.spine).applyQuaternion(turn));
    turn.multiply(p.q.chest!);
    const arm = (s: Side) => j[`upperArm${s}`].clone().sub(j.chest).applyQuaternion(turn).add(at);
    return { chest: at, turn, shoulder: { L: arm('L'), R: arm('R') } };
  }

  /** Two-bone reach; returns world turns of upper arm and forearm. */
  private reach(s: Side, from: Vector3, wrist: Vector3, pole: Vector3): [Quaternion, Quaternion] {
    const [a, b] = this.length[s];
    const to = wrist.clone().sub(from);
    const d = Math.min(a + b - 0.002, Math.max(Math.abs(a - b) + 0.02, to.length()));
    to.normalize();
    const along = (a * a + d * d - b * b) / (2 * d);
    const side = pole.clone().addScaledVector(to, -pole.dot(to)).normalize();
    const elbow = to.clone().multiplyScalar(along).addScaledVector(side, Math.sqrt(Math.max(0, a * a - along * along)));
    return this.bend(s, elbow.clone().normalize(), to.multiplyScalar(d).sub(elbow).normalize(), side.clone().cross(elbow).lengthSq() < 1e-9 ? undefined : elbow.clone().cross(wrist.clone().sub(from)).normalize());
  }

  private bend(s: Side, upper: Vector3, fore: Vector3, normal?: Vector3): [Quaternion, Quaternion] {
    const n = normal ?? upper.clone().cross(fore).normalize();
    const dir = armDir(SIGN[s]);
    const map = (to: Vector3, hinge: Vector3): Quaternion => {
      const q = new Quaternion().setFromUnitVectors(dir, to);
      const h = hinge.clone().applyQuaternion(q);
      const flat = n.clone().addScaledVector(to, -n.dot(to)).normalize();
      return new Quaternion().setFromAxisAngle(to, Math.atan2(h.clone().cross(flat).dot(to), h.dot(flat))).multiply(q);
    };
    return [map(upper, this.hinge[`u${s}`]!), map(fore, this.hinge[`f${s}`]!)];
  }

  /** Same arm, but with the elbow bending the way this body does. */
  private relax(p: Pose, s: Side, turn: Quaternion): void {
    const dir = armDir(SIGN[s]);
    const u = turn.clone().multiply(p.q[`upperArm${s}`]!);
    const f = u.clone().multiply(p.q[`foreArm${s}`]!);
    const n = dir.clone().cross(v(0, 0, 1)).normalize().applyQuaternion(u);
    this.write(p, s, turn, this.bend(s, dir.clone().applyQuaternion(u), dir.clone().applyQuaternion(f), n));
  }

  private write(p: Pose, s: Side, turn: Quaternion, [u, f]: [Quaternion, Quaternion], hand?: Quaternion): void {
    p.q[`upperArm${s}`] = mul(turn.clone().invert(), u);
    p.q[`foreArm${s}`] = mul(u.clone().invert(), f);
    if (hand) p.q[`hand${s}`] = mul(f.clone().invert(), hand);
  }

  /** Arm and wrist that hold the staff `off` metres from its middle. */
  private seize(s: Side, from: Vector3, rod: Rod, off: number, pole: Vector3): { arm: [Quaternion, Quaternion]; hand: Quaternion } {
    const g = this.grip[s];
    const size = this.length[s][0] + this.length[s][1] - 0.004;
    const solve = (o: number) => {
      const point = rod.at.clone().addScaledVector(rod.dir, o);
      let hand = new Quaternion().setFromUnitVectors(armDir(SIGN[s]), point.clone().sub(from).normalize());
      let arm!: [Quaternion, Quaternion];
      let wrist!: Vector3;
      for (let i = 0; i < 7; i++) {
        wrist = point.clone().sub(g.at.clone().applyQuaternion(hand));
        arm = this.reach(s, from, wrist, pole);
        const now = g.along.clone().applyQuaternion(arm[1]);
        const want = now.dot(rod.dir) < 0 ? rod.dir.clone().negate() : rod.dir;
        const full = new Quaternion().setFromUnitVectors(now, want);
        const angle = now.angleTo(want) / D;
        // A wrist only goes so far; across the forearm the staff turns in the loosened fist.
        const share = Math.min(1, 62 / Math.max(angle, 1)) * (1 - ease(74, 90, angle));
        hand = new Quaternion().slerp(full, share).multiply(arm[1]);
      }
      return { arm, hand, far: wrist.distanceTo(from) - size };
    };
    let best = solve(Math.min(off, this.high));
    // Out of reach: the hand slides along the staff until the arm is long enough.
    for (let d = 0.02; best.far > 0 && d < 0.7; d += 0.02) {
      for (const o of [off + d, off - d]) {
        if (Math.abs(o) > this.half - 0.1 || o > this.high) continue;
        const next = solve(o);
        if (next.far < best.far) best = next;
      }
    }
    this.miss = Math.max(this.miss, best.far);
    return best;
  }

  /** Puts the staff somewhere (in the character's own space) and the hands on it. */
  hold(p: Pose, rod: Rod, grip: Grip, left?: { at: Vector3; pole: Vector3; wrist: number }, poles?: Partial<Record<Side, Vector3>>): Pose {
    const t = this.torso(p);
    const pole = (s: Side) => (poles?.[s] ?? v(SIGN[s] * 0.6, -1, -0.45)).clone().applyQuaternion(t.turn);
    const r = this.seize('R', t.shoulder.R, rod, grip.r, pole('R'));
    this.write(p, 'R', t.turn, r.arm, r.hand);
    if (left) {
      const wrist = left.at.clone().applyQuaternion(t.turn).add(t.chest);
      this.write(p, 'L', t.turn, this.reach('L', t.shoulder.L, wrist, left.pole.clone().applyQuaternion(t.turn)));
      p.q.handL = about(v(1), -left.wrist);
    } else this.relax(p, 'L', t.turn);
    if (grip.hold > 0) {
      const free = ['upperArmL', 'foreArmL', 'handL'].map((b) => p.q[b]!.clone());
      const l = this.seize('L', t.shoulder.L, rod, grip.l, pole('L'));
      this.write(p, 'L', t.turn, l.arm, l.hand);
      ['upperArmL', 'foreArmL', 'handL'].forEach((b, i) => { p.q[b] = free[i]!.slerp(p.q[b]!, grip.hold); });
    }
    p.q.curlL = about(this.curl, 82 * grip.hold);
    return this.attach(p, rod, t);
  }

  /** The staff slung across the back; both hands are free. */
  sling(p: Pose, side = 1): Pose {
    const t = this.torso(p);
    for (const s of ['L', 'R'] as const) this.relax(p, s, t.turn);
    p.q.curlL = new Quaternion();
    const at = v(0.01, 0.0, -0.2).applyQuaternion(t.turn).add(t.chest);
    return this.attach(p, new Rod(at, mul(t.turn, about(v(0, 0, 1), 37 * side))), t);
  }

  /** Writes the staff relative to the hand that carries it. */
  private attach(p: Pose, rod: Rod, t: { turn: Quaternion; shoulder: Record<Side, Vector3> }): Pose {
    const dir = armDir(-1);
    const u = t.turn.clone().multiply(p.q.upperArmR!);
    const f = u.clone().multiply(p.q.foreArmR!);
    const hand = f.clone().multiply(p.q.handR!);
    const at = t.shoulder.R.clone().add(dir.clone().multiplyScalar(this.length.R[0]).applyQuaternion(u)).add(dir.clone().multiplyScalar(this.length.R[1]).applyQuaternion(f));
    const back = hand.clone().invert();
    // The bone sits where the sculpted hand holds the staff.
    p.staff = rod.at.clone().addScaledVector(rod.dir, this.restGrip).sub(at).applyQuaternion(back);
    p.q.staff = back.multiply(rod.turn);
    return p;
  }
}

/** Direction of the staff: 0, 0 is upright, 90, 0 points ahead, 90, 90 to the left. */
const aimed = (pitch: number, yaw: number) => mul(about(UP, yaw), about(v(1), pitch));
const copy = (p: Pose): Pose => ({ q: Object.fromEntries(Object.entries(p.q).map(([k, q]) => [k, q.clone()])), hips: p.hips.clone() });
const turned = (x: number, y: number, z: number) => mul(about(v(1), x), about(UP, y), about(v(0, 0, 1), z));

/** How the staff is carried through the everyday clips. `t` runs from 0 to 1. */
export function carry(w: Wielder, name: string, t: number, p: Pose): Pose {
  const wave = Math.sin(t * Math.PI * 2);
  const beat = Math.cos(t * Math.PI * 2);
  switch (name) {
    case 'idle': {
      const out = copy(w.rest);
      out.q.spine = turned(wave * 0.5, 0, 0);
      out.q.chest = turned(wave * 1.2, 0, 0);
      out.q.neck = turned(-wave * 0.5, 0, 0);
      out.q.head = turned(-wave * 1.1, 3 * Math.sin(t * Math.PI * 2 + 1), 0);
      const left = w.restLeft.clone().applyQuaternion(mul(out.q.spine, out.q.chest).invert());
      return w.hold(out, w.restRod, { r: w.restGrip, l: 0, hold: 0 }, { at: left, pole: v(0.95, -0.25, -0.5), wrist: 0 });
    }
    case 'walk': {
      if (w.short) {
        const at = v(-0.33, 1.14 + p.hips.y, 0.2 + 0.07 * beat);
        const turn = aimed(7 + 4 * beat, 4);
        return w.hold(p, new Rod(at.addScaledVector(UP.clone().applyQuaternion(turn), -w.restGrip), turn), { r: w.restGrip, l: 0, hold: 0 });
      }
      // A traveller's stick: set down with the left foot, left behind, and swung ahead again.
      const planted = t < 0.5;
      const k = planted ? t * 2 : ease(0.5, 1, t);
      const foot = v(-0.33, planted ? 0.005 : 0.1 * Math.sin((t - 0.5) * 2 * Math.PI), planted ? 0.44 - 0.79 * k : -0.35 + 0.79 * k);
      const hand = v(-0.3, 1.2 + 0.03 * Math.cos(t * Math.PI * 4), 0.17 + 0.13 * beat);
      const dir = hand.clone().sub(foot).normalize();
      return w.hold(p, new Rod(foot.clone().addScaledVector(dir, w.half), new Quaternion().setFromUnitVectors(UP, dir)), { r: hand.distanceTo(foot) - w.half, l: 0, hold: 0 });
    }
    case 'jog': case 'sprint': {
      // Carried level at the hip, like a spear on the march.
      const fast = name === 'sprint' ? 1 : 0;
      const at = v(-0.27, 0.99 + p.hips.y - 0.02 * fast, 0.06 + 0.07 * beat).add(v(0, 0, 0.05 * fast));
      return w.hold(p, new Rod(at, aimed(81 + 4 * wave + 5 * fast, 7 - 3 * beat)), { r: -0.05, l: 0, hold: 0 });
    }
    case 'jump': case 'fall': case 'land': {
      const low = name === 'land' ? 1 : 0;
      const at = v(-0.4, 1.22 - 0.28 * low, 0.1).add(p.hips);
      return w.hold(p, new Rod(at, aimed(64 + 14 * low + (name === 'fall' ? 6 * wave : 0), -24)), { r: 0, l: 0, hold: 0 }, undefined, { R: v(-0.9, -0.6, -0.5) });
    }
    // The raised right hand holds the umbrella.
    case 'glide': return w.sling(p, -1);
    default: return w.sling(p);
  }
}

/** One moment of a move. What is left out stays as in the moment before. */
interface Beat {
  legL?: number[]; legR?: number[];
  hips?: Triple; spine?: Triple; chest?: Triple; neck?: Triple; head?: Triple;
  /** Shift of the body, and its height above the ground. */
  move?: Triple; air?: number;
  /** Middle of the staff seen from the pelvis, then pitch and yaw. */
  staff?: [number, number, number, number, number];
  /** The staff is placed in the clip's space instead: it stands still while the body moves. */
  fixed?: boolean;
  /** Right hand, left hand (metres from the middle), and how much the left one holds. */
  grip?: Triple;
  /** Left wrist seen from the chest, where the elbow points, and a bend of the wrist. */
  left?: Triple; elbow?: Triple; wrist?: number;
  /** 1 is the sculpted stance. */
  rest?: number;
}
export type StaffKey = [time: number, beat: Beat, how?: 'snap' | 'slow' | 'flow'];
export interface StaffMove { staff: readonly StaffKey[]; life?: number }

const BLANK: Required<Omit<Beat, 'fixed' | 'left' | 'elbow'>> & { left: Triple; elbow: Triple; fixed: boolean } = {
  legL: [4, 6, 2, 3], legR: [-3, 4, 7, 5], hips: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], neck: [0, 0, 0], head: [0, 0, 0], move: [0, 0, 0], air: 0,
  staff: [0, 0.2, 0.3, 40, 10], fixed: false, grip: [-0.25, 0.25, 1], left: [0.2, -0.1, 0.2], elbow: [0.6, -1, -0.45], wrist: 0, rest: 0,
};
type Full = typeof BLANK;
const NUMBERS = Object.keys(BLANK).filter((k) => k !== 'fixed') as Exclude<keyof Full, 'fixed'>[];
const list = (x: number | number[]): number[] => (Array.isArray(x) ? x : [x]);

/** A written staff move as poses. */
export function perform(w: Wielder, move: StaffMove, fps: number): Pose[] {
  let now: Full = { ...BLANK };
  const all = move.staff.map(([t, beat, how]) => {
    now = { ...now, rest: 0, ...beat } as Full;
    if (beat.rest === 1) now = { ...now, staff: now.staff, left: w.restLeft.toArray() as Triple, elbow: [0.95, -0.25, -0.5], grip: [w.restGrip, now.grip[1], 0], air: 0, move: [0, 0, 0] };
    return { t, how, n: now };
  });
  // Hermite slopes for passages that flow through their keys.
  const slope = (i: number, get: (n: Full) => number): number => {
    const [a, c] = [all[Math.max(0, i - 1)]!, all[Math.min(all.length - 1, i + 1)]!];
    return c === a || all[i]!.how === undefined && all[i + 1]?.how !== 'flow' ? 0 : (get(c.n) - get(a.n)) / (c.t - a.t);
  };
  return Array.from({ length: Math.round(all.at(-1)!.t * fps) + 1 }, (_, f) => {
    const t = f / fps;
    const i = Math.max(0, all.findLastIndex((k) => k.t <= t + 1e-6));
    const a = all[i]!;
    const b = all[Math.min(i + 1, all.length - 1)]!;
    const span = b.t - a.t || 1;
    const u = b === a ? 0 : (t - a.t) / span;
    const k = b.how === 'snap' ? 1 - (1 - u) ** 3 : b.how === 'slow' ? u : ease(0, 1, u);
    const mix = (get: (n: Full) => number): number => {
      const [x, y] = [get(a.n), get(b.n)];
      if (b.how !== 'flow' || a === b) return x + (y - x) * k;
      const [m0, m1] = [slope(i, get) * span, slope(i + 1, get) * span];
      return (2 * u ** 3 - 3 * u * u + 1) * x + (u ** 3 - 2 * u * u + u) * m0 + (3 * u * u - 2 * u ** 3) * y + (u ** 3 - u * u) * m1;
    };
    const n = Object.fromEntries(NUMBERS.map((key) => [key, list(BLANK[key]).map((_, c) => mix((q) => list(q[key])[c] ?? list(BLANK[key])[c]!))])) as Record<(typeof NUMBERS)[number], number[]>;
    const s = Math.sin(t * 3.4) * (move.life ?? 1) * (1 - n.rest[0]!);
    n.chest[0]! += s;
    const p = pose({ ...(n as unknown as Limbs), ground: n.air[0]! });
    p.hips.add(v(...(n.move as Triple)));
    const easy = Math.min(1, Math.max(0, n.rest[0]!));
    if (easy > 0) {
      for (const [bone, q] of Object.entries(w.rest.q)) if (!/arm|hand/i.test(bone)) p.q[bone]!.slerp(q, easy);
      p.hips.lerp(w.rest.hips, easy);
    }
    // Where either key would have the staff, given how the body stands now.
    const place = (q: Full): { at: Vector3; pitch: number; yaw: number } => {
      const [x, y, z, pitch, yaw] = q.staff;
      if (q.rest === 1) return { at: w.restRod.at.clone(), pitch: NaN, yaw: 0 };
      // Held by both hands, its foot stands on the ground, however long it is.
      if (q.fixed) return { at: v(x, w.short && q.grip[2] > 0 ? y * (w.half / 0.893) : y, z), pitch, yaw };
      return { at: v(x, y, z).applyQuaternion(about(UP, n.hips[1]!)).add(v(0, w.stand, 0)).add(p.hips), pitch, yaw: yaw + n.hips[1]! };
    };
    const [from, to] = [place(a.n), place(b.n)];
    const line = (q: { pitch: number; yaw: number }) => (Number.isNaN(q.pitch) ? w.restRod.turn.clone() : aimed(q.pitch, q.yaw));
    let turn: Quaternion;
    if (Number.isNaN(from.pitch) || Number.isNaN(to.pitch)) turn = line(from).slerp(line(to), k);
    else turn = aimed(n.staff[3]!, mix((q) => q.staff[4]! + (q.fixed ? 0 : n.hips[1]!)));
    const at = from.at.lerp(to.at, k);
    if (b.how === 'flow' && !a.n.fixed && !b.n.fixed && !a.n.rest && !b.n.rest) at.copy(place({ ...a.n, staff: n.staff as Full['staff'] }).at);
    return w.hold(p, new Rod(at, turn), { r: n.grip[0]!, l: n.grip[1]!, hold: Math.min(1, Math.max(0, n.grip[2]!)) },
      { at: v(...(n.left as Triple)), pole: v(...(n.elbow as Triple)), wrist: n.wrist[0]! });
  });
}
