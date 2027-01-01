import type { StaffKey, StaffMove } from './staff.ts';

/**
 * Gun shu, the art of the long staff, for the wanderer: smashes, sweeps, thrusts, the flower
 * of the spinning staff, and a vault. Everything begins and ends in the sculpted stance.
 */
type Leg = number[];
/** A leg whose sole stays level: thigh lift, knee bend, spread, heel raised. */
const leg = (lift: number, knee: number, wide = 4, heel = 0): Leg => [lift, knee, lift - knee + heel, wide];
const BOW_L = { legL: leg(56, 60, 6), legR: leg(-32, 12, 8, 24) };
const BOW_R = { legR: leg(56, 60, 6), legL: leg(-32, 12, 8, 24) };
const EMPTY = { legR: leg(36, 58, 9), legL: leg(32, 28, 3, 24) };
const HORSE = { legL: leg(50, 62, 30), legR: leg(50, 62, 30) };
const STAND = { legL: leg(4, 6, 3), legR: leg(-3, 4, 5) };
const REST: StaffKey[1] = { rest: 1, hips: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], neck: [0, 0, 0], head: [0, 0, 0], wrist: 0 };
/** Resting after the body has turned all the way round. */
const around = (turns: number): StaffKey[1] => ({ ...REST, hips: [0, 360 * turns, 0] });
const both = (r: number, l: number): { grip: [number, number, number] } => ({ grip: [r, l, 1] });
/** The staff stands beside her while the left hand speaks. */
const BESIDE = { staff: [-0.3, 0.9, 0.09, 1, 0] as [number, number, number, number, number], fixed: true, grip: [0.47, 0.2, 0] as [number, number, number] };

export const WANDERER: Record<string, StaffMove> = {
  /** Pi gun, the smash from above, answered by liao gun, the other end rising from below. */
  strike1: { staff: [
    [0, { ...REST }],
    [0.17, { ...EMPTY, staff: [0.02, 0.62, 0.02, -32, 8], ...both(-0.28, 0.16), fixed: false, spine: [-6, -8, 0], chest: [-12, -14, 0], head: [4, 18, 0], elbow: [0.9, -0.5, 0] }],
    [0.31, { ...BOW_L, staff: [0.02, 0.2, 0.46, 97, 2], ...both(-0.34, 0.12), spine: [12, 10, 0], chest: [18, 16, 0], head: [-18, -22, 0], move: [0, 0, 0.17] }, 'snap'],
    [0.44, { staff: [0.02, 0.19, 0.47, 99, 2], chest: [19, 18, 0], move: [0, 0, 0.18] }],
    [0.6, { legL: leg(34, 40, 6), legR: leg(-10, 20, 8, 24), staff: [0, 0.34, 0.36, 236, -6], ...both(-0.22, 0.2), spine: [-6, -14, 0], chest: [-12, -24, 0], head: [6, 32, 0], move: [0, 0, 0.12] }, 'snap'],
    [0.76, { staff: [0, 0.36, 0.36, 244, -6], move: [0, 0, 0.1] }],
    [1.12, { ...REST, staff: [0, 0.3, 0.3, 360, 0] }],
  ] },
  /** Sao gun, the level sweep with the whole body behind it, then chuo gun, the thrust. */
  strike2: { staff: [
    [0, { ...EMPTY, staff: [-0.05, 0.3, 0.3, 50, -40], ...both(-0.25, 0.2), fixed: false }],
    [0.15, { ...EMPTY, staff: [-0.2, 0.3, 0.16, 84, -122], ...both(-0.1, 0.25), hips: [0, -20, 0], spine: [0, -18, 0], chest: [0, -30, 0], head: [0, 56, 0] }],
    [0.31, { ...HORSE, staff: [0.14, 0.24, 0.36, 92, 74], ...both(-0.32, 0.06), hips: [0, 14, 0], spine: [4, 18, 0], chest: [6, 34, 0], head: [-4, -52, 0], move: [0, 0, 0.1] }, 'snap'],
    [0.5, { ...EMPTY, staff: [-0.08, 0.3, 0.06, 90, 4], ...both(-0.42, 0.18), hips: [0, 0, 0], spine: [0, -14, 0], chest: [0, -32, 0], head: [0, 42, 0], move: [0, 0, -0.03] }],
    [0.62, { ...BOW_L, staff: [0, 0.33, 0.86, 88, 0], ...both(-0.62, -0.28), spine: [10, 16, 0], chest: [14, 26, 0], head: [-18, -34, 0], move: [0, 0, 0.32] }, 'snap'],
    [0.86, { staff: [0, 0.33, 0.88, 88, 0], chest: [15, 28, 0], move: [0, 0, 0.34] }],
    [1.25, REST],
  ] },
  /** A full turn in the air with the staff overhead, and the smash that lands with her. */
  strike3: { staff: [
    [0, { ...EMPTY, staff: [-0.1, 0.25, 0.28, 60, -50], ...both(-0.25, 0.2), fixed: false, hips: [0, -24, 0], chest: [10, -20, 0] }],
    [0.16, { legL: leg(46, 66, 8), legR: leg(46, 70, 8), staff: [-0.14, 0.2, 0.24, 80, -70], hips: [8, -46, 0], chest: [16, -24, 0], head: [-10, 30, 0] }],
    [0.36, { legL: [58, 92, 30, 6], legR: [-12, 40, 40, 6], staff: [0, 0.6, 0.04, 62, 10], ...both(-0.2, 0.18), hips: [0, 90, 0], chest: [-6, 0, 0], head: [0, 0, 0], air: 0.44 }],
    [0.58, { legL: [30, 76, 36, 8], legR: [-20, 70, 40, 8], staff: [0, 0.64, -0.02, -40, 4], ...both(-0.3, 0.12), hips: [-6, 292, 0], chest: [-16, 0, 0], head: [6, 0, 0], air: 0.5 }, 'slow'],
    [0.74, { legL: leg(74, 92, 8), legR: [-22, 66, 38, 8], staff: [0, -0.08, 0.66, 108, 0], ...both(-0.4, 0.02), hips: [10, 360, 0], spine: [14, 0, 0], chest: [20, 0, 0], head: [-26, 0, 0], air: 0, move: [0, 0, 0.16] }, 'snap'],
    [1.12, { staff: [0, -0.09, 0.66, 108, 0], head: [-28, 0, 0], move: [0, 0, 0.17] }],
    [1.6, around(1)],
  ] },
  /** The meadow wakes: the staff turns overhead like a wheel, then is planted and everything blooms. */
  skill: { staff: [
    [0, REST],
    [0.3, { ...STAND, staff: [0, 0.66, 0.08, 86, -40], grip: [0.02, 0.2, 0], fixed: false, left: [0.24, 0.1, 0.24], elbow: [0.7, -1, -0.2], chest: [-6, 0, 0], head: [-8, 0, 0], air: 0.02 }],
    [0.55, { staff: [0, 0.72, 0.06, 88, 130], legL: [8, 14, 30, 4], legR: [-10, 24, 36, 4], left: [0.36, 0.06, 0.16], air: 0.16 }, 'flow'],
    [0.85, { staff: [0, 0.72, 0.06, 90, 560], legL: [14, 30, 36, 4], legR: [-14, 46, 40, 4], left: [0.42, 0.12, 0.05], air: 0.3 }, 'flow'],
    [1.2, { staff: [0, 0.72, 0.06, 88, 1060], legL: [16, 36, 38, 4], legR: [-16, 52, 40, 4], left: [0.42, 0.18, 0.02], air: 0.38 }, 'flow'],
    [1.5, { staff: [0, 0.72, 0.1, 20, 1400], legL: [26, 60, 38, 5], legR: [-10, 74, 40, 5], ...both(-0.1, 0.1), chest: [-14, 0, 0], head: [2, 0, 0], air: 0.62 }, 'flow'],
    [1.62, { staff: [0, 0.74, 0.12, 2, 1440], chest: [-16, 0, 0], air: 0.66 }],
    [1.8, { legL: leg(76, 96, 12), legR: [-6, 88, 34, 12], staff: [0.02, 0.9, 0.42, 1, 1440], fixed: true, ...both(0.22, -0.02), hips: [6, 0, 0], spine: [8, 0, 0], chest: [12, 0, 0], head: [6, 0, 0], air: 0 }, 'snap'],
    [2.2, { chest: [10, 0, 0], head: [-14, 0, 0] }],
    [2.6, { ...STAND, legL: leg(14, 20, 6), legR: leg(6, 18, 6), chest: [-4, 0, 0], head: [-10, 0, 0], hips: [0, 0, 0], spine: [0, 0, 0], ...both(0.35, 0.12) }],
    [3.1, REST],
  ] },
  /** The vault: the staff takes her weight while both feet fly ahead. */
  leap: { staff: [
    [0, REST],
    [0.24, { ...BOW_L, staff: [-0.1, 0.78, 0.22, -24, -6], fixed: true, ...both(0.2, -0.12), spine: [10, 0, 0], chest: [10, -8, 0], head: [-10, 0, 0], move: [0, 0, -0.08] }],
    [0.44, { legL: [66, 40, 20, 4], legR: [20, 50, 30, 4], staff: [-0.12, 0.88, 0.3, -6, -4], ...both(0.34, 0.06), hips: [-24, -14, 0], chest: [4, -10, 0], head: [10, 10, 0], move: [0.05, 0, 0.06], air: 0.3 }],
    [0.62, { legL: [46, 2, 18, 3], legR: [34, 6, 16, 3], staff: [-0.12, 0.9, 0.34, 4, -4], ...both(0.42, 0.16), hips: [-38, -20, 0], spine: [12, 0, 0], chest: [12, 0, 0], head: [14, 14, 0], move: [0.1, 0.1, 0.22], air: 0.44 }, 'snap'],
    [0.82, { legL: [45, 4, 18, 3], legR: [30, 12, 16, 3], staff: [-0.12, 0.9, 0.36, 10, -4], hips: [-35, -20, 0], move: [0.1, 0.08, 0.25], air: 0.42 }],
    [1.08, { legL: leg(60, 84, 8), legR: leg(40, 76, 8), staff: [-0.22, 0.86, 0.3, 14, 0], ...both(0.3, 0.05), hips: [10, 0, 0], spine: [8, 0, 0], chest: [10, 0, 0], head: [-16, 0, 0], move: [0, 0, 0.14], air: 0 }],
    [1.36, { ...BOW_L, staff: [0, 0.3, 0.44, 84, 10], fixed: false, ...both(-0.34, 0.14), hips: [0, 0, 0], chest: [8, 14, 0], head: [-10, -14, 0], move: [0, 0, 0.1] }, 'snap'],
    [1.62, { staff: [0, 0.3, 0.45, 84, 10] }],
    [2.05, REST],
  ] },
  /** Wu hua gun, the staff as a flower on both sides, a low sweep, a turn, smash and thrust. */
  kata: { staff: [
    [0, REST],
    [0.35, { ...EMPTY, staff: [0, 0.3, 0.3, 40, 8], ...both(-0.14, 0.14), fixed: false, chest: [4, 0, 0] }],
    [0.62, { ...STAND, staff: [-0.2, 0.3, 0.3, 200, 14], ...both(-0.12, 0.12), chest: [0, -18, 0], head: [0, 14, 0] }, 'flow'],
    [0.89, { staff: [0.16, 0.3, 0.32, 400, -14], chest: [0, 18, 0], head: [0, -14, 0] }, 'flow'],
    [1.16, { staff: [-0.2, 0.32, 0.3, 600, 14], chest: [0, -18, 0], head: [0, 14, 0] }, 'flow'],
    [1.43, { staff: [0.16, 0.3, 0.32, 800, -14], chest: [0, 18, 0], head: [0, -14, 0] }, 'flow'],
    [1.75, { ...BOW_L, staff: [0, 0.2, 0.44, 816, 0], ...both(-0.34, 0.12), chest: [16, 10, 0], spine: [8, 0, 0], head: [-16, -8, 0], move: [0, 0, 0.14] }, 'snap'],
    [2.15, { ...EMPTY, staff: [-0.2, 0.25, 0.16, 808, -110], ...both(-0.1, 0.25), spine: [0, -16, 0], chest: [6, -26, 0], head: [0, 46, 0], move: [0, 0, 0] }],
    [2.42, { legL: leg(88, 106, 14), legR: leg(26, 22, 44, 10), staff: [0.1, -0.02, 0.42, 828, 70], ...both(-0.32, 0.08), spine: [14, 12, 0], chest: [14, 22, 0], head: [-14, -34, 0] }, 'snap'],
    [2.75, { staff: [0.1, -0.02, 0.42, 828, 76] }],
    [3.15, { ...STAND, staff: [0, 0.34, 0.26, 720, 90], ...both(-0.22, 0.22), hips: [0, 180, 0], spine: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0], legR: [40, 70, 30, 6] }],
    [3.5, { ...BOW_R, legL: leg(-32, 12, 8, 24), staff: [0, 0.24, 0.44, 818, 0], ...both(-0.34, 0.12), hips: [0, 360, 0], spine: [8, 0, 0], chest: [16, 0, 0], head: [-18, 0, 0], move: [0, 0, 0.12] }, 'snap'],
    [3.85, { ...EMPTY, staff: [-0.08, 0.3, 0.06, 810, 4], ...both(-0.42, 0.18), spine: [0, -14, 0], chest: [0, -30, 0], head: [0, 40, 0], move: [0, 0, 0] }],
    [4.0, { ...BOW_L, staff: [0, 0.33, 0.84, 808, 0], ...both(-0.62, -0.28), spine: [10, 16, 0], chest: [14, 26, 0], head: [-18, -34, 0], move: [0, 0, 0.3] }, 'snap'],
    [4.4, { staff: [0, 0.33, 0.85, 808, 0] }],
    // The closing pose: staff along the right arm behind her, left palm forward.
    [4.85, { ...EMPTY, staff: [-0.34, 0.3, -0.2, 768, 24], grip: [0.16, 0, 0], left: [0.1, 0.16, 0.42], elbow: [0.7, -1, 0], wrist: -40, spine: [0, -6, 0], chest: [-4, -16, 0], head: [0, 20, 0], move: [0, 0, 0] }, 'snap'],
    [5.4, { staff: [-0.34, 0.3, -0.2, 769, 24] }],
    [5.9, { ...around(1), staff: [0, 0.3, 0.3, 720, 0] }],
  ], life: 0.6 },
  /** Slow circles: weight pours from leg to leg and the staff follows. */
  taichi: { staff: [
    [0, REST],
    [0.9, { ...HORSE, legL: leg(30, 38, 20), legR: leg(30, 38, 20), staff: [0, 0.1, 0.34, 90, 90], ...both(-0.28, 0.28), fixed: false, head: [6, 0, 0] }],
    [1.7, { legL: leg(44, 54, 24), legR: leg(16, 20, 24), staff: [0.06, 0.36, 0.4, 62, 84], move: [0.1, 0, 0], chest: [0, 20, 0], head: [0, 10, 0] }, 'flow'],
    [2.5, { legL: leg(26, 34, 20), legR: leg(26, 34, 20), staff: [0, 0.62, 0.22, 90, 92], move: [0, 0, 0], chest: [-6, 0, 0], head: [-10, 0, 0] }, 'flow'],
    [3.3, { legL: leg(16, 20, 24), legR: leg(44, 54, 24), staff: [-0.06, 0.34, 0.4, 118, 96], move: [-0.1, 0, 0], chest: [0, -20, 0], head: [0, -10, 0] }, 'flow'],
    [4.1, { legL: leg(30, 38, 20), legR: leg(30, 38, 20), staff: [0, 0.14, 0.38, 90, 90], move: [0, 0, 0], chest: [4, 0, 0], head: [6, 0, 0] }, 'flow'],
    [4.8, { ...STAND, staff: [-0.02, 0.32, 0.34, 30, 60], ...both(-0.1, 0.3), chest: [0, 0, 0], head: [0, 0, 0] }, 'flow'],
    [5.6, REST],
  ], life: 1 },
  /** A wanderer's greeting: hand on the heart, and a bow beside the planted staff. */
  salute: { staff: [
    [0, REST],
    [0.4, { ...STAND, ...BESIDE, left: [0.0, 0.1, 0.2], elbow: [0.9, -0.7, 0.1], chest: [-3, 0, 0] }],
    [0.9, { left: [-0.01, 0.1, 0.2], spine: [14, 0, 0], chest: [14, 0, 0], head: [16, 0, 0] }],
    [1.4, { spine: [15, 0, 0], chest: [15, 0, 0], head: [16, 0, 0] }],
    [1.9, { spine: [0, 0, 0], chest: [0, 0, 0], head: [-3, 0, 5] }],
    [2.4, REST],
  ] },
  /** Waving on tiptoe, one hand on the staff. */
  wave: { staff: [
    [0, REST],
    [0.3, { legL: leg(4, 4, 3, 20), legR: leg(0, 4, 3, 20), ...BESIDE, left: [0.3, 0.46, 0.12], elbow: [1, -0.5, 0], chest: [-4, 0, -5], head: [-3, 0, 8] }],
    ...[0, 1, 2, 3, 4].map((i): StaffKey => [0.48 + i * 0.2, { legL: leg(4, 4 + (i % 2) * 6, 3, 20 - (i % 2) * 14), legR: leg(0, 4 + (i % 2) * 6, 3, 20 - (i % 2) * 14), left: i % 2 ? [0.3, 0.47, 0.12] : [0.44, 0.38, 0.12], chest: [-4, 0, i % 2 ? -3 : -7], head: [-3, 0, i % 2 ? 4 : 10] }]),
    [1.9, REST],
  ] },
  /** A hop with the staff thrown high. */
  cheer: { staff: [
    [0, REST],
    [0.22, { legL: leg(38, 58, 5), legR: leg(38, 58, 5), staff: [-0.2, 0.24, 0.26, 20, 20], fixed: false, grip: [0, 0.2, 0], left: [0.2, -0.05, 0.22], chest: [14, 0, 0], head: [-8, 0, 0] }],
    [0.42, { legL: [4, 30, 40, 4], legR: [-10, 62, 40, 4], staff: [-0.2, 0.84, 0.08, 14, 80], left: [0.24, 0.5, 0.06], elbow: [1, 0.2, 0], chest: [-10, 0, 0], head: [-10, 0, 0], air: 0.3 }, 'snap'],
    [0.66, { legL: leg(34, 50, 5), legR: leg(34, 50, 5), staff: [-0.2, 0.7, 0.14, 30, 80], left: [0.22, 0.36, 0.14], chest: [8, 0, 0], air: 0 }],
    [0.9, { ...STAND, legR: [-6, 70, 30, 4], staff: [-0.18, 0.82, 0.1, 12, 80], left: [0.16, 0.24, 0.2], elbow: [0.8, -0.8, 0], chest: [-4, 0, 7], head: [-2, 0, 12] }, 'snap'],
    [1.6, { legR: [-6, 74, 30, 4], staff: [-0.18, 0.82, 0.1, 4, 80], chest: [-4, 0, 8], head: [-2, 0, 14] }],
    [2.15, REST],
  ] },
  /** Patted on the head: she hugs the staff and sways. */
  happy: { staff: [
    [0, REST],
    [0.35, { legL: leg(8, 14, 1), legR: leg(6, 14, 1), staff: [-0.06, 0.9, 0.3, 3, 90], fixed: true, ...both(0.44, 0.24), head: [12, 0, 10], chest: [6, 0, 3], elbow: [0.9, -1, 0] }],
    ...[0, 1, 2, 3].map((i): StaffKey => [0.8 + i * 0.42, { hips: [0, i % 2 ? 5 : -5, 0], head: [10, 0, i % 2 ? 12 : -12], chest: [5, 0, i % 2 ? 5 : -5], staff: [-0.06, 0.9, 0.3, i % 2 ? 5 : 1, 90] }]),
    [2.5, REST],
  ] },
  /** Startled: a hop back, then peeking out from behind the staff. */
  startled: { staff: [
    [0, REST],
    [0.14, { legL: [20, 40, 20, 8], legR: [14, 44, 20, 8], staff: [-0.1, 0.34, 0.3, -6, 0], fixed: false, grip: [0.1, 0.2, 0], left: [0.3, 0.2, 0.2], chest: [-14, 0, 0], head: [-6, 0, 0], air: 0.12, move: [0, 0, -0.06] }, 'snap'],
    [0.42, { legL: leg(20, 34, 2), legR: leg(4, 26, 2), staff: [0.0, 0.12, 0.36, 2, 0], ...both(0.3, 0.06), chest: [8, 20, 0], head: [6, -22, 6], air: 0, move: [0, 0, -0.14] }],
    [1.5, { staff: [0.01, 0.12, 0.36, 3, 0], chest: [8, 23, 0], head: [6, -25, 9] }],
    [2.1, REST],
  ] },
  /** Chin up, a twirl of the staff, and its foot knocks on the ground. */
  proud: { staff: [
    [0, REST],
    [0.3, { ...STAND, staff: [-0.3, 0.26, 0.3, 190, -8], fixed: false, grip: [0, 0.2, 0], left: [0.17, -0.1, 0.1], elbow: [0.95, -0.25, -0.5], chest: [-4, -10, 0], head: [-4, 8, 0] }, 'flow'],
    [0.62, { staff: [-0.28, 0.2, 0.2, 360, 0], grip: [0.3, 0.2, 0], chest: [-12, 0, 0], head: [-10, 0, 0] }, 'flow'],
    [0.72, { legL: leg(4, 4, 10), legR: leg(2, 4, 10), staff: [-0.33, 0.9, 0.12, 360, 0], fixed: true, grip: [0.44, 0.2, 0], left: [0.17, -0.13, 0.08], chest: [-13, 0, 0] }, 'snap'],
    [1.2, { head: [5, 0, -6], chest: [-13, 0, 0] }],
    [1.8, { head: [-9, 0, 5] }],
    [2.3, { ...REST, staff: [0, 0, 0, 360, 0] }],
  ] },
  /** Giggling behind her hand. */
  giggle: { staff: [
    [0, REST],
    [0.3, { ...STAND, ...BESIDE, left: [0.05, 0.26, 0.17], elbow: [0.6, -1, 0.1], chest: [6, 0, 0], head: [6, 0, -7] }],
    ...[0, 1, 2, 3, 4, 5].map((i): StaffKey => [0.42 + i * 0.16, { chest: [i % 2 ? 9 : 4, 0, 0], spine: [i % 2 ? 4 : 1, 0, 0], head: [i % 2 ? 11 : 5, 0, -8] }]),
    [2, REST],
  ] },
};

/** Her own staff is short and heavy at the top: no vault, she rises with it and strikes on the way down. */
export const PRIESTESS: Record<string, StaffMove> = {
  ...WANDERER,
  leap: { staff: [
    [0, REST],
    [0.24, { legL: leg(46, 66, 8), legR: leg(46, 70, 8), staff: [-0.06, 0.16, 0.34, 70, -20], fixed: false, ...both(0.1, -0.2), hips: [6, -10, 0], spine: [8, 0, 0], chest: [14, -8, 0], head: [-12, 8, 0] }],
    [0.48, { legL: [52, 88, 34, 6], legR: [-8, 34, 40, 6], staff: [0, 0.56, 0.16, -14, 4], ...both(0.08, -0.22), hips: [-6, 0, 0], spine: [-4, 0, 0], chest: [-12, 0, 0], head: [4, 0, 0], air: 0.5 }],
    [0.62, { staff: [0, 0.6, 0.12, -26, 4], chest: [-16, 0, 0], air: 0.58 }, 'slow'],
    [0.84, { ...BOW_L, staff: [0, 0.06, 0.6, 104, 0], ...both(0.06, -0.3), hips: [0, 0, 0], spine: [12, 0, 0], chest: [18, 0, 0], head: [-22, 0, 0], air: 0, move: [0, 0, 0.2] }, 'snap'],
    [1.3, { staff: [0, 0.05, 0.6, 105, 0], move: [0, 0, 0.21] }],
    [1.8, REST],
  ] },
};
