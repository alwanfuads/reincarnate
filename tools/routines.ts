import { Vector3 } from 'three';
import { armDir, ease, pose, type Limbs, type Pose } from './clips.ts';
import type { Take } from './mocap.ts';

/** A move written as key poses. */
export interface Written { poses(fps: number): Pose[] }
export type Routine = Take | Written;

/** Arm measurements of the hero whose moves are being written, relative to the chest joint. */
export interface Arms { shoulder: number; rise: number; upper: number; fore: number }
let arms: Arms;
export const measure = (a: Arms): void => void (arms = a);

/** Brings a hand to a place in front of the chest (left is +x, up +y, front +z); `out` lifts the elbow sideways. */
interface Reach { hand: [x: number, y: number, z: number]; out?: number; wrist?: number }
type ArmKey = number[] | Reach;
interface Stance extends Omit<Limbs, 'armL' | 'armR'> { armL?: ArmKey; armR?: ArmKey }

/** Finds the joint angles by trying small changes; exact enough within a millimetre or two. */
function solve(side: 1 | -1, r: Reach): number[] {
  const name = side > 0 ? 'L' : 'R';
  const goal = new Vector3(...r.hand);
  const cost = (a: number[]): number => {
    const { q } = pose({ [`arm${name}`]: [a[0]!, a[1]!, a[2]!, a[3]!, 0] });
    const p = new Vector3(arms.shoulder * side, arms.rise, 0);
    const up = q[`upperArm${name}`]!;
    const elbow = armDir(side).multiplyScalar(arms.upper).applyQuaternion(up);
    p.add(elbow).add(armDir(side).multiplyScalar(arms.fore + 0.06).applyQuaternion(up.clone().multiply(q[`foreArm${name}`]!)));
    // Out and down is how elbows hang; through the ribs is not.
    return p.distanceTo(goal) + Math.abs(elbow.x * side / arms.upper - (r.out ?? 0.35)) * 0.12 + Math.max(0, -elbow.z) * 0.15;
  };
  let best = [60, 20, 90, 20];
  let low = cost(best);
  for (const start of [[20, 40, 120, 40], [100, 40, 120, 30], [30, 80, 130, 60], [140, 30, 60, 0]]) if (cost(start) < low) low = cost(best = start);
  for (let size = 30; size > 0.2; size *= 0.72) {
    for (let again = 0; again < 6; again++) {
      for (let k = 0; k < 4; k++) {
        for (const d of [size, -size]) {
          const next = best.slice();
          next[k]! += d;
          if (next[2]! < 2 || next[2]! > 150 || next[1]! < 0 || next[1]! > 110 || Math.abs(next[3]!) > 80) continue;
          const c = cost(next);
          if (c < low) [best, low] = [next, c];
        }
      }
    }
  }
  return [...best, r.wrist ?? 0];
}

/** `snap` arrives fast and settles; the default eases in and out. */
type Key = [time: number, stance: Stance, how?: 'snap' | 'slow'];
type Numbers = Record<string, number[]>;
const FILL: Record<string, number[]> = { armL: [0, 13, 12, 0, 0], armR: [0, 13, 12, 0, 0], legL: [0, 2, 0, 2], legR: [0, 2, 0, 2], hips: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], neck: [0, 0, 0], head: [0, 0, 0], move: [0, 0, 0, 0] };
const numbers = (l: Stance): Numbers => Object.fromEntries(Object.entries(FILL).map(([k, fill]) => {
  const raw = (l as Record<string, unknown>)[k] as ArmKey | undefined;
  const given: readonly (number | undefined)[] = k === 'move' ? [l.at?.x, l.at?.y, l.at?.z, l.ground]
    : raw && !Array.isArray(raw) ? solve(k === 'armL' ? 1 : -1, raw) : ((raw as number[] | undefined) ?? []);
  return [k, fill.map((f, i) => given[i] ?? f)];
}));

/** Breathing keeps held poses alive. */
function keys(list: readonly Key[], life = 1): Written {
  return {
    poses: (fps) => {
      const all = list.map(([t, l, how]) => ({ t, how, n: numbers(l) }));
      return Array.from({ length: Math.round(all.at(-1)!.t * fps) + 1 }, (_, f) => {
        const t = f / fps;
        const i = Math.max(0, all.findLastIndex((k) => k.t <= t + 1e-6));
        const a = all[i]!;
        const b = all[Math.min(i + 1, all.length - 1)]!;
        const u = b === a ? 0 : (t - a.t) / (b.t - a.t);
        const k = b.how === 'snap' ? 1 - (1 - u) ** 3 : b.how === 'slow' ? u : ease(0, 1, u);
        const n = Object.fromEntries(Object.keys(FILL).map((key) => [key, a.n[key]!.map((v, j) => v + (b.n[key]![j]! - v) * k)])) as Numbers;
        const s = Math.sin(t * 3.4) * life;
        n.chest![0]! += s * 1.1;
        n.armL![1]! += s * 0.8;
        n.armR![1]! += s * 0.8;
        const at = n.move!;
        const p = pose({ ...(n as unknown as Limbs), at: undefined, ground: at[3] });
        // The pelvis may be turned towards its stride; the footing only knows the legs.
        p.hips.x += at[0]!;
        p.hips.y += at[1]!;
        p.hips.z += at[2]!;
        return p;
      });
    },
  };
}
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
/** A leg whose sole stays level: thigh lift, knee bend, spread, heel raised by so many degrees. */
const leg = (lift: number, knee: number, wide = 4, heel = 0): [number, number, number, number] => [lift, knee, lift - knee + heel, wide];

/** Gong bu, the bow stance: front knee over the foot, back leg driving. */
const BOW_L = { legL: leg(58, 62, 6), legR: leg(-34, 12, 8, 26) };
const BOW_R = { legR: leg(58, 62, 6), legL: leg(-34, 12, 8, 26) };
/** Xu bu, the empty stance: weight on the back leg, front toes barely touching. */
const EMPTY = { legR: leg(38, 62, 9), legL: leg(34, 30, 3, 24) };
const STAND = { legL: leg(4, 6, 3), legR: leg(-3, 4, 5) };
const EASY: Stance = { ...STAND, armL: [4, 11, 18], armR: [6, 11, 20], head: [0, -2, 1] };
/** Shooting stance: left side towards the target, feet apart. */
const SIDE = { legL: leg(10, 10, 20), legR: leg(6, 10, 20) };
const aim = (pull: number, tilt = 0): Stance => ({
  hips: [0, -62, 0], spine: [0, -8, tilt * 0.4], chest: [0, -14, tilt * 0.6], neck: [0, 34, 0], head: [0, 44, 0],
  armL: [6, 88, 4], armR: [20 - 14 * pull, 84 + 6 * pull, 96 + 46 * pull, 52 - 34 * pull],
});

const take = (from: string, face: number, beats: Take['beats'], more: Partial<Take> = {}): Take => ({ from, face, beats, ...more });

const GESTURES: Record<string, Routine> = {
  /** Bao quan li: the fist-and-palm salute, with a bow. */
  salute: keys([
    [0, EASY], [0.35, { ...STAND, armL: { hand: [0.02, 0.16, 0.3], out: 0.75 }, armR: { hand: [-0.03, 0.15, 0.27], out: 0.75 }, chest: [-4, 0, 0] }],
    [0.8, { ...STAND, armL: { hand: [0.02, 0.18, 0.36], out: 0.75 }, armR: { hand: [-0.03, 0.17, 0.33], out: 0.75 }, spine: [14, 0, 0], chest: [14, 0, 0], head: [16, 0, 0] }],
    [1.35, { ...STAND, armL: { hand: [0.02, 0.18, 0.36], out: 0.75 }, armR: { hand: [-0.03, 0.17, 0.33], out: 0.75 }, spine: [15, 0, 0], chest: [15, 0, 0], head: [16, 0, 0] }],
    [1.85, { ...STAND, armL: { hand: [0.02, 0.16, 0.3], out: 0.75 }, armR: { hand: [-0.03, 0.15, 0.27], out: 0.75 }, head: [-3, 0, 5] }], [2.4, EASY],
  ]),
  /** Waving with the whole body, on tiptoe. */
  wave: keys([
    [0, EASY], [0.3, { legL: leg(4, 4, 3, 22), legR: leg(0, 4, 3, 22), armR: [150, 34, 40, -10], armL: { hand: [0.16, -0.12, 0.16] }, chest: [-4, 0, 6], head: [-3, 0, -9] }],
    ...[0, 1, 2, 3, 4].map((i): Key => [0.5 + i * 0.2, { legL: leg(4, 4 + (i % 2) * 6, 3, 22 - (i % 2) * 14), legR: leg(0, 4 + (i % 2) * 6, 3, 22 - (i % 2) * 14), armR: [150, i % 2 ? 12 : 42, i % 2 ? 22 : 58, -10], armL: { hand: [0.16, -0.12, 0.16] }, chest: [-4, 0, i % 2 ? 3 : 8], head: [-3, 0, i % 2 ? -4 : -11] }]),
    [1.9, EASY],
  ]),
  /** A little hop with both fists up. */
  cheer: keys([
    [0, EASY], [0.22, { legL: leg(38, 58, 5), legR: leg(38, 58, 5), armL: [-10, 18, 60], armR: [-10, 18, 60], chest: [16, 0, 0], head: [-10, 0, 0] }],
    [0.42, { legL: [4, 30, 40, 4], legR: [-10, 62, 40, 4], armL: [160, 24, 24], armR: [160, 24, 24], chest: [-10, 0, 0], head: [-10, 0, 0], ground: 0.3 }, 'snap'],
    [0.66, { legL: leg(34, 50, 5), legR: leg(34, 50, 5), armL: [140, 30, 60], armR: [140, 30, 60], chest: [8, 0, 0] }],
    [0.9, { ...STAND, legR: [-6, 70, 30, 4], armL: { hand: [0.17, 0.27, 0.2], out: 0.5 }, armR: { hand: [-0.17, 0.27, 0.2], out: 0.5 }, chest: [-4, 0, -7], head: [-2, 0, -12] }, 'snap'],
    [1.7, { ...STAND, legR: [-6, 74, 30, 4], armL: { hand: [0.17, 0.28, 0.2], out: 0.5 }, armR: { hand: [-0.17, 0.28, 0.2], out: 0.5 }, chest: [-4, 0, -8], head: [-2, 0, -14] }], [2.2, EASY],
  ]),
  /** Head patted: shoulders up, leaning into it, swaying. */
  happy: keys([
    [0, EASY], [0.3, { legL: leg(8, 14, 0), legR: leg(6, 14, 0), armL: { hand: [0.05, 0.12, 0.17], out: 0.2 }, armR: { hand: [-0.05, 0.1, 0.17], out: 0.2 }, head: [12, 0, 10], chest: [6, 0, 3] }],
    ...[0, 1, 2, 3].map((i): Key => [0.75 + i * 0.42, { legL: leg(8, 14, 0), legR: leg(6, 14, 0), armL: { hand: [0.05, 0.13, 0.17], out: 0.2 }, armR: { hand: [-0.05, 0.11, 0.17], out: 0.2 }, hips: [0, i % 2 ? 5 : -5, 0], head: [10, 0, i % 2 ? 12 : -12], chest: [5, 0, i % 2 ? 5 : -5] }]),
    [2.5, EASY],
  ]),
  /** Startled: a jump backwards, then arms crossed in front. */
  startled: keys([
    [0, EASY], [0.14, { legL: [20, 40, 20, 8], legR: [14, 44, 20, 8], armL: [70, 60, 70], armR: [70, 60, 70], chest: [-14, 0, 0], head: [-6, 0, 0], ground: 0.12, at: v(0, 0, -0.06) }, 'snap'],
    [0.4, { legL: leg(20, 34, 2), legR: leg(4, 26, 2), armL: { hand: [-0.06, 0.14, 0.2], out: 0.35 }, armR: { hand: [0.06, 0.1, 0.22], out: 0.35 }, chest: [9, 22, 0], head: [4, -24, 4], at: v(0, 0, -0.14) }],
    [1.5, { legL: leg(20, 34, 2), legR: leg(4, 26, 2), armL: { hand: [-0.06, 0.15, 0.2], out: 0.35 }, armR: { hand: [0.06, 0.11, 0.22], out: 0.35 }, chest: [9, 24, 0], head: [4, -26, 6], at: v(0, 0, -0.14) }],
    [2.1, EASY],
  ]),
  /** Hands on hips, chin up. */
  proud: keys([
    [0, EASY], [0.35, { legL: leg(4, 4, 12), legR: leg(2, 4, 12), armL: { hand: [0.17, -0.16, 0.06], out: 0.95 }, armR: { hand: [-0.17, -0.16, 0.06], out: 0.95 }, chest: [-12, 0, 0], head: [-8, 0, 0] }, 'snap'],
    [0.9, { legL: leg(4, 4, 12), legR: leg(2, 4, 12), armL: { hand: [0.17, -0.16, 0.06], out: 0.95 }, armR: { hand: [-0.17, -0.16, 0.06], out: 0.95 }, chest: [-13, 0, 0], head: [6, 0, 6] }],
    [1.8, { legL: leg(4, 4, 12), legR: leg(2, 4, 12), armL: { hand: [0.17, -0.16, 0.06], out: 0.95 }, armR: { hand: [-0.17, -0.16, 0.06], out: 0.95 }, chest: [-14, 0, 0], head: [-9, 0, -5] }], [2.3, EASY],
  ]),
  /** Giggling behind a hand. */
  giggle: keys([
    [0, EASY], [0.3, { ...STAND, armR: { hand: [-0.02, 0.25, 0.19], out: 0.4 }, armL: { hand: [-0.06, -0.02, 0.17], out: 0.35 }, chest: [6, 0, 0], head: [6, 0, 7] }],
    ...[0, 1, 2, 3, 4, 5].map((i): Key => [0.42 + i * 0.16, { ...STAND, armR: { hand: [-0.02, 0.25, 0.19], out: 0.4 }, armL: { hand: [-0.06, -0.02, 0.17], out: 0.35 }, chest: [i % 2 ? 9 : 4, 0, 0], spine: [i % 2 ? 4 : 1, 0, 0], head: [i % 2 ? 11 : 5, 0, 8] }]),
    [2, EASY],
  ]),
};

const SWORD: Record<'strike1' | 'strike2' | 'strike3' | 'skill' | 'leap' | 'kata' | 'taichi', Routine> = {
  /** Pi and liao: a chop from above in the bow stance, answered by a rising cut. */
  strike1: keys([
    [0, { ...EMPTY, armR: [40, 20, 70, 20, -10], armL: [40, 30, 80, 40], chest: [4, -10, 0] }],
    [0.2, { ...EMPTY, armR: [172, 16, 62, 0, 24], armL: [70, 40, 40, 20], spine: [-5, -14, 0], chest: [-12, -26, 0], head: [0, 26, 0] }],
    [0.34, { ...BOW_L, armR: [46, 6, 4, 22, -38], armL: [-40, 70, 30], spine: [10, 16, 0], chest: [20, 30, 0], head: [-16, -30, 0], at: v(0, 0, 0.16) }, 'snap'],
    [0.46, { ...BOW_L, armR: [36, 8, 4, 26, -40], armL: [-46, 74, 30], spine: [11, 20, 0], chest: [22, 36, 0], head: [-16, -34, 0], at: v(0, 0, 0.18) }],
    [0.62, { legL: leg(34, 40, 6), legR: leg(-10, 20, 8, 24), armR: [150, 46, 8, -20, -30], armL: [20, 60, 60], spine: [-6, -18, 0], chest: [-14, -38, -6], head: [4, 40, 0], at: v(0, 0, 0.1) }, 'snap'],
    [0.8, { legL: leg(30, 36, 6), legR: leg(-10, 20, 8, 24), armR: [158, 52, 6, -24, -26], armL: [16, 62, 60], spine: [-7, -20, 0], chest: [-15, -42, -6], head: [4, 42, 0], at: v(0, 0, 0.08) }], [1.1, EASY],
  ]),
  /** Ping mo and ci: a level sweep that opens the guard, then the straight thrust. */
  strike2: keys([
    [0, { legL: leg(20, 30, 6), legR: leg(-6, 20, 8, 16), armR: [150, 46, 8, -20, -30], armL: [20, 60, 60], chest: [-10, -36, 0], head: [4, 36, 0] }],
    [0.16, { ...EMPTY, armR: [66, 84, 30, -30, -40], armL: [60, 20, 90, 40], spine: [0, -22, 0], chest: [0, -42, 0], head: [0, 48, 0] }],
    [0.3, { ...BOW_R, armR: [80, 4, 12, 62, -50], armL: [-30, 80, 20], spine: [4, 24, 0], chest: [6, 46, 0], head: [-4, -50, 0], at: v(0, 0, 0.1) }, 'snap'],
    [0.5, { ...EMPTY, armR: [20, 24, 116, 14, -60], armL: [84, 6, 10, 10], spine: [0, -12, 0], chest: [2, -30, 0], head: [0, 34, 0], at: v(0, 0, -0.04) }],
    [0.62, { ...BOW_R, armR: [92, 3, 0, 12, -36], armL: [-62, 70, 6], spine: [12, 18, 0], chest: [14, 28, 0], head: [-18, -34, 0], at: v(0, 0, 0.34) }, 'snap'],
    [0.88, { ...BOW_R, armR: [94, 3, 0, 12, -36], armL: [-66, 72, 6], spine: [13, 19, 0], chest: [15, 30, 0], head: [-19, -36, 0], at: v(0, 0, 0.36) }], [1.2, EASY],
  ]),
  /** Xuan zi, the butterfly kick, with the blade going round. */
  strike3: take('88_06', 0.17, [[0.17, 0], [0.38, 0.2], [0.68, 0.56], [0.95, 0.84], [1.2, 1.1], [1.5, 1.35]], { leap: 1.4 }),
  /** Xuan zi zhuan ti: a flat spinning leap; a flurry of blades follows. */
  skill: take('87_01', 1.05, [[1.05, 0], [1.6, 0.42], [2.2, 1.05], [2.66, 1.5], [3.3, 1.95], [4.3, 2.6]], { leap: 1.3 }),
  /** Tobi geri, the flying kick. */
  leap: take('90_05', 1.5, [[1.0, 0], [1.55, 0.38], [2.3, 1.05], [2.73, 1.5], [3.3, 2.0]], { leap: 1.5, boost: 1.1 }),
  /** From the kata Bassai: open-hand guards, turns and strikes. */
  kata: take('135_01', 9.4, [[8.9, 0], [11, 1.5], [13.1, 2.9], [14.5, 3.8], [16.5, 5.2]], { boost: 1.18, travel: 0.6 }),
  taichi: take('12_04', 30, [[28.2, 0], [36.8, 5.6]], { boost: 1.1 }),
};

export const ROUTINES: Record<string, Record<string, Routine>> = {
  swordswoman: { ...SWORD, ...GESTURES },
  swordsman: {
    strike1: SWORD.strike1, strike2: SWORD.strike2, strike3: SWORD.strike3,
    /** Iai: coiled low with the blade at the hip, then a level cut, a rising one and the splitting chop. */
    skill: keys([
      [0, EASY],
      [0.4, { legR: leg(62, 74, 12), legL: leg(-18, 44, 12, 30), armR: [14, 4, 96, 74, -20], armL: [26, 10, 100, 50], spine: [14, 16, 0], chest: [16, 34, 0], head: [-16, -44, 0] }],
      [1.14, { legR: leg(68, 84, 13), legL: leg(-20, 50, 13, 30), armR: [10, 2, 104, 80, -20], armL: [24, 8, 104, 56], spine: [17, 19, 0], chest: [19, 40, 0], head: [-20, -52, 0] }, 'slow'],
      [1.3, { ...BOW_R, armR: [72, 92, 8, -24, -36], armL: [-40, 66, 24], spine: [8, -16, 0], chest: [10, -34, 0], head: [-10, 44, 0], at: v(0, 0, 0.3) }, 'snap'],
      [1.5, { ...BOW_R, armR: [70, 96, 8, -28, -36], armL: [-44, 68, 24], spine: [8, -18, 0], chest: [10, -38, 0], head: [-10, 48, 0], at: v(0, 0, 0.32) }],
      [1.7, { legL: leg(34, 40, 6), legR: leg(-10, 20, 8, 24), armR: [150, 46, 8, -20, -30], armL: [20, 60, 60], spine: [-6, 12, 0], chest: [-14, 20, -6], head: [4, -24, 0], at: v(0, 0, 0.3) }, 'snap'],
      [1.96, { ...EMPTY, armR: [176, 12, 58, 0, 24], armL: [150, 16, 60, 10], spine: [-8, -4, 0], chest: [-16, -8, 0], head: [4, 10, 0], at: v(0, 0, 0.3) }],
      [2.12, { ...BOW_L, armR: [44, 4, 4, 20, -40], armL: [44, 10, 20, 40], spine: [16, 6, 0], chest: [24, 10, 0], head: [-24, -14, 0], at: v(0, 0, 0.56) }, 'snap'],
      [2.55, { ...BOW_L, armR: [40, 4, 4, 22, -42], armL: [30, 24, 30, 30], spine: [16, 6, 0], chest: [25, 12, 0], head: [-24, -16, 0], at: v(0, 0, 0.58) }],
      [3.1, EASY],
    ]),
    leap: SWORD.leap,
    /** From the kata Empi, with a blade in the hand. */
    kata: take('135_02', 4.2, [[4.1, 0], [5.2, 0.6], [5.9, 1.3], [6.6, 1.9], [8.5, 2.6], [9.3, 3.2], [10.4, 3.9], [11.5, 4.6], [13.1, 5.6]], { boost: 1.15, travel: 0.6 }),
    taichi: SWORD.taichi,
    ...GESTURES,
  },
  archer: {
    /** A quick shot from the empty stance. */
    strike1: keys([
      [0, { ...SIDE, ...aim(0) }], [0.26, { ...SIDE, ...aim(1) }], [0.36, { ...SIDE, ...aim(1.05) }],
      [0.42, { ...SIDE, ...aim(0.9), armR: [0, 92, 30, 0], chest: [0, -22, 0] }, 'snap'], [0.68, { ...SIDE, ...aim(0.9), armR: [0, 94, 22, 0], chest: [0, -24, 0] }], [1, EASY],
    ]),
    /** The second from one knee, aimed a little upwards. */
    strike2: keys([
      [0, { ...SIDE, ...aim(0.2) }],
      [0.26, { ...aim(0.8, 8), legL: leg(76, 92, 14), legR: [-4, 82, 30, 12] }],
      [0.4, { ...aim(1.05, 10), legL: leg(80, 96, 14), legR: [-4, 90, 30, 12] }],
      [0.46, { ...aim(0.9, 10), armR: [0, 92, 30, 0], legL: leg(80, 96, 14), legR: [-4, 90, 30, 12] }, 'snap'],
      [0.72, { ...aim(0.9, 10), armR: [0, 94, 22, 0], legL: leg(80, 96, 14), legR: [-4, 90, 30, 12] }], [1.15, EASY],
    ]),
    /** The flying swallow: the turning leap from the kata Empi. */
    strike3: take('135_02', 35.2, [[34.9, 0], [35.9, 0.55], [36.5, 0.9], [37.3, 1.3], [37.9, 1.62], [38.6, 2.0]], { leap: 1.6, boost: 1.1 }),
    /** Hassetsu, the eight steps of kyudo: raise, draw apart, hold, release, remain. */
    skill: keys([
      [0, EASY],
      [0.35, { ...SIDE, hips: [0, -62, 0], chest: [0, -6, 0], neck: [0, 30, 0], head: [0, 34, 0], armL: [60, 20, 20, 10], armR: [60, 20, 40, 20] }],
      [0.85, { ...SIDE, hips: [0, -62, 0], chest: [-8, -6, 0], neck: [0, 30, 0], head: [-10, 34, 0], armL: [142, 26, 14, 0], armR: [142, 26, 40, 0], ground: 0.14 }],
      [1.45, { ...aim(1), legL: [14, 34, 34, 12], legR: [-12, 46, 40, 10], ground: 0.38 }],
      [2.0, { ...aim(1.12, 2), legL: [16, 38, 36, 12], legR: [-14, 52, 42, 10], ground: 0.42 }],
      [2.07, { ...aim(0.9, 4), armR: [-6, 96, 10, 0], chest: [-4, -26, 0], legL: [18, 30, 36, 14], legR: [-20, 56, 42, 12], ground: 0.4, at: v(0, 0, -0.1) }, 'snap'],
      [2.6, { ...aim(0.9, 2), armR: [-8, 96, 6, 0], chest: [-4, -28, 0], legL: [14, 26, 30, 14], legR: [-14, 40, 36, 12], ground: 0.26, at: v(0, 0, -0.1) }],
      [3.0, { ...SIDE, ...aim(0.9), armR: [-4, 60, 20, 0], legL: leg(30, 44, 14), legR: leg(20, 40, 14) }], [3.4, EASY],
    ]),
    /** From the kata Bassai: turning with the knife hand. */
    leap: take('135_01', 25.2, [[24.8, 0], [25.7, 0.45], [26.4, 0.85], [27.6, 1.2], [28.5, 1.7], [30, 2.3]], { boost: 1.2 }),
    /** From the kata Empi. */
    kata: take('135_02', 4.2, [[4.1, 0], [5.2, 0.6], [5.9, 1.3], [6.6, 1.9], [8.5, 2.6], [9.3, 3.2], [10.4, 3.9], [11.5, 4.6], [13.1, 5.6]], { boost: 1.15, travel: 0.6 }),
    taichi: take('12_04', 47, [[44.9, 0], [53.5, 5.6]], { boost: 1.1, mirror: true }),
    ...GESTURES,
  },
};
