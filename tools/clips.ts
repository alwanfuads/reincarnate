import { Matrix4, Quaternion, Vector3 } from 'three';

/**
 * Poses are written for a neutral skeleton: legs straight down, arms 40 degrees out,
 * facing +Z, left = +X. Every hero is bound so that zero rotation gives this stance.
 */
export const ARM_ANGLE = (40 * Math.PI) / 180;
export const SIDES = [['L', 1], ['R', -1]] as const;
export const armDir = (s: number) => new Vector3(Math.sin(ARM_ANGLE) * s, -Math.cos(ARM_ANGLE), 0);
const v = (x: number, y: number, z = 0) => new Vector3(x, y, z);

/** Leg measurements that keep feet on the floor. */
export interface Legs {
  thigh: number;
  shin: number;
  sole: number;
  /** How far the hip joints lie below the centre of the pelvis. */
  drop?: number;
}
let legs: Legs;
let armSpread = 0;
/** Sets whose legs and sleeves the following poses are for. */
export function wear(l: Legs, spread = 0): void {
  legs = l;
  armSpread = spread;
}

/** `staff` is where a carried staff sits in the right hand. */
export type Pose = { q: Record<string, Quaternion>; hips: Vector3; staff?: Vector3; /** Size of a sword: it is gone while both hands are busy. */ sword?: number };
const D = Math.PI / 180;
const X = v(1, 0);
const Z = v(0, 0, 1);
const about = (axis: Vector3, deg: number) => new Quaternion().setFromAxisAngle(axis, deg * D);
/** X swings forward (negative) or back, Z spreads, Y twists. Applied Z first, then Y, then X. */
const rot = (x: number, y = 0, z = 0) => about(X, x).multiply(about(v(0, 1), y)).multiply(about(Z, z));

/** Swing (forward is positive), spread from vertical, elbow bend, inward turn of the forearm, wrist. */
type Arm = [number, number, number, number?, number?];

export interface Limbs {
  armL?: Arm;
  armR?: Arm;
  /** Leg: thigh lift (forward is positive), knee bend, foot pitch (toes down is positive), spread. */
  legL?: [number, number, number, number?];
  legR?: [number, number, number, number?];
  hips?: [number, number, number];
  spine?: [number, number, number];
  chest?: [number, number, number];
  neck?: [number, number, number];
  head?: [number, number, number];
  at?: Vector3;
  /** Raise or lower the body so the lowest foot touches the floor, plus this much air. */
  ground?: number;
}

export function pose(l: Limbs): Pose {
  const q: Record<string, Quaternion> = {};
  for (const [n, s] of SIDES) {
    const [reach, spread, elbow, inward = 0, wrist = 0] = (s > 0 ? l.armL : l.armR) ?? [0, 13, 12];
    // With wide sleeves and long hair the elbows stay in front of the back.
    const swing = armSpread && reach < 0 ? reach * 0.35 : reach;
    // Wide sleeves need room beside the body, but not once the arm is raised.
    const room = armSpread * Math.max(0, Math.min(1, (70 - spread) / 50)) * Math.max(0, Math.cos(swing * D));
    q[`upperArm${n}`] = rot(-swing, -inward * s, (spread + room - 40) * s);
    // Elbow hinge is perpendicular to the bound arm, bending towards the front.
    q[`foreArm${n}`] = about(armDir(s).cross(Z).normalize(), elbow);
    q[`hand${n}`] = rot(-wrist);
    const [lift, knee, foot, wide = 2] = (s > 0 ? l.legL : l.legR) ?? [0, 2, 0];
    q[`thigh${n}`] = rot(-lift, 0, wide * s);
    q[`shin${n}`] = rot(knee);
    q[`foot${n}`] = rot(foot);
  }
  for (const b of ['hips', 'spine', 'chest', 'neck', 'head'] as const) q[b] = rot(...(l[b] ?? [0, 0, 0]));
  const hips = l.at?.clone() ?? new Vector3();
  if (l.ground !== undefined) hips.y = footing(q) + l.ground;
  return { q, hips };
}

/** Height of the pelvis, relative to standing straight, at which the lowest foot touches the floor. */
function footing(q: Record<string, Quaternion>): number {
    let low = Infinity;
    for (const [n] of SIDES) {
      const p = v(0, -legs.thigh).applyQuaternion(q[`thigh${n}`]!);
      const shin = q[`thigh${n}`]!.clone().multiply(q[`shin${n}`]!);
      p.add(v(0, -legs.shin).applyQuaternion(shin));
      const foot = shin.multiply(q[`foot${n}`]!);
      for (const sole of [v(0, -legs.sole, 0.13), v(0, -legs.sole, -0.05)]) low = Math.min(low, p.y + sole.applyQuaternion(foot).y);
    }
    return -(legs.thigh + legs.shin + legs.sole) - low;
}

/** A bone whose Y runs along a blade and whose Z is the side of the edge. */
export function bladeTurn(along: Vector3, edge: Vector3): Quaternion {
  const y = along.clone().normalize();
  const z = edge.clone().addScaledVector(y, -edge.dot(y)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z), y, z));
}
/** A sword in the right fist: low and close to the line of the arm, or ready, towards the thumb. The edge faces away from the arm. */
export function inHand(p: Pose, how: 'low' | 'ready' | 'trail' | 'away'): Pose {
  const a = armDir(-1);
  const t = { low: 34, ready: 60, trail: -44, away: 34 }[how] * D;
  p.sword = how === 'away' ? 0.001 : 1;
  if (how === 'trail') {
    // On the run the blade trails behind, and its arm swings less.
    const still = pose({ armR: [-24, 22, 20] }).q;
    for (const b of ['upperArmR', 'foreArmR', 'handR']) p.q[b]!.slerp(still[b]!, 0.8);
  }
  p.q.sword = bladeTurn(a.clone().multiplyScalar(Math.cos(t)).addScaledVector(Z, Math.sin(t)), a.clone().multiplyScalar(Math.sin(t)).addScaledVector(Z, -Math.cos(t)));
  return p;
}

const TAU = Math.PI * 2;
/** One leg of a gait. Phase 0 is the forward contact. */
const leg = (p: number, reach: number, lift: number, bias: number): [number, number, number] => {
  const thigh = reach * Math.cos(p) + bias;
  const swing = Math.max(0, -Math.sin(p)) ** 1.3;
  const knee = 6 + lift * swing + 10 * Math.max(0, Math.sin(p)) ** 2;
  // Flat while planted, toes trailing while swinging.
  const flat = thigh - knee;
  return [thigh, knee, Math.sin(p) > -0.15 ? Math.max(-22, Math.min(35, flat * 0.9)) : 18 * swing];
};
const gait = (t: number, g: { reach: number; lift: number; bias: number; arm: number; elbow: number; lean: number; air: number; twist: number }): Pose => {
  const p = t * TAU;
  const c = Math.cos(p);
  return pose({
    legL: leg(p, g.reach, g.lift, g.bias), legR: leg(p + Math.PI, g.reach, g.lift, g.bias),
    armL: [-g.arm * c, 14, g.elbow - g.arm * 0.35 * c], armR: [g.arm * c, 14, g.elbow + g.arm * 0.35 * c],
    hips: [g.lean * 0.4, -g.twist * c, 0], spine: [g.lean * 0.3, g.twist * 0.8 * c, 0], chest: [g.lean * 0.3, g.twist * c, 0],
    head: [-g.lean * 0.7, -g.twist * 0.8 * c, 0],
    ground: g.air * Math.abs(Math.sin(p)) ** 1.5,
  });
};

/** Smooth closed curve through [phase, value] keys. */
const curve = (keys: readonly (readonly [number, number])[], t: number): number => {
  const n = keys.length;
  const u = ((t % 1) + 1) % 1;
  let i = keys.findLastIndex((k) => k[0] <= u);
  if (i < 0) i = n - 1;
  const at = (k: number) => {
    const turn = Math.floor(k / n);
    const key = keys[k - turn * n]!;
    return [key[0] + turn, key[1]] as const;
  };
  const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  const span = c[0] - b[0];
  const k = (u - b[0]) / span;
  const m0 = ((c[1] - a[1]) / (c[0] - a[0])) * span;
  const m1 = ((d[1] - b[1]) / (d[0] - b[0])) * span;
  return (2 * k ** 3 - 3 * k * k + 1) * b[1] + (k ** 3 - 2 * k * k + k) * m0 + (3 * k * k - 2 * k ** 3) * c[1] + (k ** 3 - k * k) * m1;
};
type Keys = readonly (readonly [number, number])[];
/** Runs are keyed per leg. Phase 0 is the moment the foot lands; `off` is when it leaves the ground. */
interface Run { thigh: Keys; knee: Keys; foot: Keys; off: number; air: number; lean: number; arm: number; elbow: number; twist: number; roll: number }
const JOG: Run = {
  thigh: [[0, 30], [0.1, 22], [0.2, 5], [0.36, -24], [0.46, -17], [0.6, 14], [0.74, 42], [0.86, 43]],
  knee: [[0, 16], [0.1, 36], [0.2, 36], [0.36, 15], [0.46, 52], [0.6, 96], [0.74, 82], [0.86, 36]],
  // Pitch of the sole in the world, toes down is positive.
  foot: [[0, -9], [0.08, 0], [0.2, 4], [0.36, 46], [0.46, 66], [0.6, 62], [0.74, 24], [0.88, -6]],
  off: 0.36, air: 0.035, lean: 12, arm: 32, elbow: 76, twist: 9, roll: 4,
};
const SPRINT: Run = {
  thigh: [[0, 36], [0.1, 20], [0.2, -4], [0.32, -31], [0.43, -22], [0.58, 22], [0.72, 64], [0.84, 62]],
  knee: [[0, 20], [0.1, 34], [0.2, 30], [0.32, 13], [0.43, 64], [0.58, 116], [0.72, 104], [0.86, 46]],
  foot: [[0, 2], [0.1, 6], [0.2, 16], [0.32, 54], [0.43, 78], [0.58, 76], [0.72, 36], [0.88, 2]],
  off: 0.32, air: 0.06, lean: 27, arm: 46, elbow: 82, twist: 13, roll: 5,
};
const run = (t: number, g: Run): Pose => {
  const at = (u: number): Pose => {
    const side = (k: number): [number, number, number, number] => {
      const thigh = curve(g.thigh, u + k);
      const knee = curve(g.knee, u + k);
      return [thigh, knee, Math.max(-28, Math.min(48, curve(g.foot, u + k) + thigh - knee)), 1];
    };
    const wave = (lag: number) => Math.cos((u - lag) * TAU);
    const arm = (s: number): Arm => {
      // The hand trails the shoulder a little, so the swing flows instead of ticking.
      const swing = -s * g.arm * wave(0.03) + 3;
      const late = -s * wave(0.1);
      return [swing, 13, g.elbow + 20 * late, 12 + 12 * late, 7 * -s * wave(0.2)];
    };
    const sway = Math.sin((u + 0.06) * TAU);
    const beat = Math.sin((u - 0.1) * TAU * 2);
    return pose({
      legL: side(0), legR: side(0.5), armL: arm(1), armR: arm(-1),
      hips: [g.lean * 0.35 + beat * 1.5, -g.twist * wave(0), g.roll * sway],
      spine: [g.lean * 0.4 - beat * 1.5, g.twist * 0.9 * wave(0.02), -g.roll * 0.8 * sway],
      chest: [g.lean * 0.35 - beat * 2, g.twist * 1.1 * wave(0.05), -g.roll * 0.5 * sway],
      neck: [-g.lean * 0.3, -g.twist * 0.4 * wave(0.05), 0],
      head: [-g.lean * 0.5 + beat * 2, -g.twist * 0.55 * wave(0.05), g.roll * 0.3 * sway],
      at: v(0.014 * sway, 0),
    });
  };
  const now = at(t);
  const half = ((t % 0.5) + 0.5) % 0.5;
  // Planted: the foot carries the pelvis. Between steps: a short ballistic arc.
  if (half < g.off) now.hips.y = footing(now.q);
  else {
    const k = (half - g.off) / (0.5 - g.off);
    const from = footing(at(g.off - 1e-4).q);
    const to = footing(at(0).q);
    now.hips.y = from + (to - from) * k + g.air * 4 * k * (1 - k);
  }
  return now;
};
export const ease = (a: number, b: number, t: number) => {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

export interface Clip {
  name: string;
  seconds: number;
  loop: boolean;
  at(t: number): Pose;
}
const CLIPS: Clip[] = [
  { name: 'idle', seconds: 4, loop: true, at: (t) => {
    const b = Math.sin(t * TAU);
    const twitch = Math.exp(-(((t - 0.62) * 28) ** 2)) * 16;
    return pose({ chest: [b * 1.3, 0, 0], spine: [b * 0.5, 2, 0], head: [-b * 1.2, -3 + 4 * Math.sin(t * TAU + 1), 1],
      armL: [3 + b, 9 + b * 0.8, 16], armR: [5 + b, 9 + b * 0.8, 20], legL: [4, 5, 1, 3], legR: [-3, 4, -1, 5], ground: 0 });
  } },
  { name: 'walk', seconds: 1.05, loop: true, at: (t) => gait(t, { reach: 23, lift: 48, bias: 3, arm: 20, elbow: 18, lean: 3, air: 0, twist: 5 }) },
  { name: 'jog', seconds: 0.66, loop: true, at: (t) => run(t, JOG) },
  { name: 'sprint', seconds: 0.5, loop: true, at: (t) => run(t, SPRINT) },
  { name: 'jump', seconds: 0.45, loop: false, at: (t) => {
    const up = ease(0, 0.35, t);
    const tuck = ease(0.3, 1, t);
    return pose({ armL: [60 * up - 35 * tuck, 20 + 38 * up, 25], armR: [60 * up - 35 * tuck, 20 + 38 * up, 25], chest: [-6 * up, 0, 0], head: [4, 0, 0],
      legL: [12 + 30 * tuck, 25 + 45 * tuck, 25], legR: [-14 * up + 10 * tuck, 14 + 30 * tuck, 30] });
  } },
  { name: 'fall', seconds: 1, loop: true, at: (t) => {
    const s = Math.sin(t * TAU);
    return pose({ armL: [10 + s * 6, 78 + s * 7, 22], armR: [10 - s * 6, 78 - s * 7, 22], chest: [6, 0, s * 2], head: [10, 0, 0],
      legL: [28 + s * 5, 42, 25], legR: [6 - s * 5, 30, 28] });
  } },
  { name: 'land', seconds: 0.4, loop: false, at: (t) => {
    const k = Math.sin(Math.min(1, t / 0.3) * Math.PI / 2) * (1 - ease(0.3, 1, t));
    return pose({ legL: [8 + 48 * k, 6 + 82 * k, -34 * k, 5], legR: [4 + 40 * k, 6 + 78 * k, -38 * k, 6], hips: [16 * k, 0, 0], chest: [14 * k, 0, 0], head: [-14 * k, 0, 0],
      armL: [-18 * k, 16 + 30 * k, 18 + 20 * k], armR: [-18 * k, 16 + 30 * k, 18 + 20 * k], ground: 0 });
  } },
  { name: 'swim_idle', seconds: 2, loop: true, at: (t) => {
    const s = Math.sin(t * TAU);
    const c = Math.cos(t * TAU);
    return pose({ armL: [38 + c * 14, 58 + s * 16, 40], armR: [38 - c * 14, 58 + s * 16, 40], hips: [6, 0, 0], head: [-6, 0, 0],
      legL: [26 + s * 22, 42 - c * 18, 25, 10], legR: [26 - s * 22, 42 + c * 18, 25, 10], at: v(0, s * 0.025) });
  } },
  { name: 'swim', seconds: 1.3, loop: true, at: (t) => {
    const p = t * TAU;
    const stroke = (k: number): [number, number, number] => {
      const u = (((t + k) % 1) + 1) % 1;
      // Pull through the water, then recover over the surface.
      const swing = u < 0.55 ? 172 - 165 * ease(0, 0.55, u) : 7 - 195 * ease(0.55, 1, u);
      return [swing, 16 + (u > 0.55 ? 22 * Math.sin(((u - 0.55) / 0.45) * Math.PI) : 0), u < 0.55 ? 38 * Math.sin((u / 0.55) * Math.PI) : 55 * Math.sin(((u - 0.55) / 0.45) * Math.PI)];
    };
    return pose({ hips: [78, 0, 0], spine: [-4, 10 * Math.sin(p), 0], chest: [-6, 12 * Math.sin(p), 0], neck: [-28, 0, 0], head: [-34, 0, 0],
      armL: stroke(0), armR: stroke(0.5), legL: [4 + 17 * Math.sin(p * 3), 16 - 9 * Math.sin(p * 3), 45], legR: [4 - 17 * Math.sin(p * 3), 16 + 9 * Math.sin(p * 3), 45],
      at: v(0, 0.27, -0.25) });
  } },
  { name: 'climb', seconds: 1.1, loop: true, at: (t) => {
    const c = Math.cos(t * TAU);
    const s = Math.sin(t * TAU);
    return pose({ armL: [146 + c * 26, 26, 42 - c * 30], armR: [146 - c * 26, 26, 42 + c * 30], chest: [-5, c * 7, c * 4], spine: [0, 0, c * 3], head: [-22, -c * 5, 0],
      legL: [52 - c * 32, 82 - c * 34, 8, 16], legR: [52 + c * 32, 82 + c * 34, 8, 16], hips: [4, 0, -c * 4], at: v(c * 0.02, s * s * 0.03, 0.06) });
  } },
  { name: 'glide', seconds: 2.4, loop: true, at: (t) => {
    const s = Math.sin(t * TAU);
    return pose({ armR: [172 + s * 2, 6, 6], armL: [-14 + s * 5, 52 + s * 6, 20], chest: [-4, 6, -5 + s * 2], spine: [5, 0, -3], hips: [13 + s * 3, 0, s * 3], head: [-4, -6, 6],
      legL: [-8 + s * 5, 22, 38, 3], legR: [16 - s * 4, 48, 38, 3] });
  } },
];

/** Samples every clip for a hero's leg lengths. */
export function sampleClips(l: Legs, spread = 0, carry: (name: string, t: number, p: Pose) => Pose = (_, __, p) => p, fps = 30): { name: string; times: number[]; poses: Pose[] }[] {
  wear(l, spread);
  return CLIPS.map((c) => {
    // Fast cycles need enough samples to stay round.
    const n = Math.max(24, Math.round(c.seconds * fps));
    return {
      name: c.name,
      times: Array.from({ length: n + 1 }, (_, i) => (i / n) * c.seconds),
      poses: Array.from({ length: n + 1 }, (_, i) => {
        const t = c.loop ? (i % n) / n : i / n;
        return carry(c.name, t, c.at(t));
      }),
    };
  });
}
