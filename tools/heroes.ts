import { Matrix4, Vector3 } from 'three';

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

export type Rgb = [number, number, number];
export type Joint = 'hips' | 'spine' | 'chest' | 'neck' | 'head' | 'top'
  | `${'upperArm' | 'foreArm' | 'hand' | 'fingers' | 'thigh' | 'shin' | 'foot' | 'toe'}${'L' | 'R'}`;
export interface Part {
  /** Follow these chains; the nearest links win. */
  chains?: string[];
  /** Rigid attachment; `cut` removes the surface. */
  bone?: string;
  /** Arm with the sleeve around it; `chains` carries the hanging part. */
  arm?: 'L' | 'R';
  /** A leg of its own, where the sculpted legs touch. */
  leg?: 'L' | 'R';
  /** Cloth over the shoulders: follows chest and arms on top, the chains below. */
  drape?: boolean;
  /** Share left on the body near the root of a chain: [bone, start, end] measured in metres from the root. */
  anchor?: string;
}

const dark = ([r, g, b]: Rgb) => Math.max(r, g, b) < 0.32;
const segment = (p: Vector3, a: Vector3, b: Vector3): number => {
  const d = b.clone().sub(a);
  const t = Math.min(1, Math.max(0, p.clone().sub(a).dot(d) / d.lengthSq()));
  return p.distanceTo(a.clone().addScaledVector(d, t));
};
const path = (p: Vector3, pts: Vector3[]): number => {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) best = Math.min(best, segment(p, pts[i]!, pts[i + 1]!));
  return best;
};

export interface HeroDef {
  id: string;
  /** Source file name inside the folder given on the command line. */
  file: string;
  /** Brings the source to metres, feet at y = 0, facing +Z. */
  place: Matrix4;
  triangles: number;
  /** Joint positions in the posed source model. */
  joints: Record<Joint, Vector3>;
  /** Turn of the pelvis in the source pose, radians about Y. */
  pelvisYaw: number;
  /** Height of the ankle above the floor when standing flat. */
  sole: number;
  /** Hair and cloth chains: attachment bone, then points from root to tip. */
  springs: { name: string; parent: string; points: Vector3[] }[];
  /** Decides which loose part a vertex belongs to, or null for the body. */
  part?(p: Vector3, color: Rgb, n: Vector3): Part | null;
  /** Names the part of vertices that are certain; the others are grown from these. */
  seed?(p: Vector3, color: Rgb): string | null;
  /** What each grown part follows. */
  parts?: Record<string, Part>;
  /** True where two grown parts are really one surface and must stay connected. */
  joined?(a: string, b: string, p: Vector3): boolean;
  /** Extra degrees between arms and body, for wide sleeves. */
  armSpread?: number;
  /** Centre line of a bow to sling across the back. */
  bow?: Vector3[];
  /** The source's colours and surface stay exactly as they are. */
  plain?: boolean;
  /** What a surface looks like in places that the source covers, as far as the design tells. */
  under?(p: Vector3, part: string): Rgb | null;
  /** Turn of the head in the source pose, radians about Y. */
  headYaw?: number;
  /** A sword in the right hand, in the source pose; `edge` is the side it curves out to. */
  blade?: { grip: Vector3; pommel: Vector3; tip: Vector3; edge: Vector3 };
  /** Radius of the staff where a fist hides it. */
  rod?: number;
  /** Turn of each foot in the source pose, toes down, degrees. */
  footPitch?: Record<'L' | 'R', number>;
  /** A staff in the right hand: where it is held and both of its ends, in the source pose. */
  staff?: { grip: Vector3; top: Vector3; foot: Vector3 };
  /** How the open left hand would hold a staff: a point in the palm, the staff's direction there, and where the fingers bend. */
  fist?: { grip: Vector3; along: Vector3; knuckles: Vector3 };
  /** Optional repaint of the baked colour, given surface position. */
  repaint?(p: Vector3, color: Rgb, part: string): Rgb | null;
  credit: { title: string; author: string; url: string; license: string };
}
const scale = (s: number) => new Matrix4().makeScale(s, s, s);
const move = (x: number, y: number, z: number) => new Matrix4().makeTranslation(v(x, y, z));

export const HEROES: HeroDef[] = [
  {
    id: 'swordswoman', file: 'swordprinces.glb', triangles: 34000,
    place: move(-0.04, 0.85, -0.06).multiply(scale(0.893)),
    pelvisYaw: 0, sole: 0.14,
    joints: {
      hips: v(0, 0.97, 0.03), spine: v(0, 1.06, 0.03), chest: v(0, 1.17, 0.02), neck: v(0, 1.41, -0.02), head: v(0, 1.47, -0.005), top: v(0, 1.66, 0),
      upperArmL: v(0.13, 1.345, -0.03), foreArmL: v(0.178, 1.09, -0.025), handL: v(0.253, 0.89, 0.005), fingersL: v(0.27, 0.77, 0.02),
      upperArmR: v(-0.13, 1.345, -0.03), foreArmR: v(-0.17, 1.09, -0.025), handR: v(-0.25, 0.89, 0.005), fingersR: v(-0.27, 0.77, 0.02),
      thighL: v(0.085, 0.91, 0.03), shinL: v(0.147, 0.48, 0), footL: v(0.187, 0.14, -0.055), toeL: v(0.2, 0.03, 0.09),
      thighR: v(-0.085, 0.91, 0.03), shinR: v(-0.15, 0.48, 0), footR: v(-0.188, 0.14, -0.055), toeR: v(-0.21, 0.03, 0.09),
    },
    springs: [
      { name: 'coatL', parent: 'hips', points: [v(0.13, 0.95, -0.08), v(0.21, 0.73, -0.14), v(0.25, 0.48, -0.14)] },
      { name: 'coatC', parent: 'hips', points: [v(0, 0.95, -0.12), v(0, 0.74, -0.2), v(0, 0.52, -0.25)] },
      { name: 'coatR', parent: 'hips', points: [v(-0.13, 0.95, -0.08), v(-0.21, 0.73, -0.14), v(-0.27, 0.5, -0.14)] },
      { name: 'lockL', parent: 'head', points: [v(0.075, 1.5, 0.05), v(0.07, 1.34, 0.06)] },
      { name: 'lockR', parent: 'head', points: [v(-0.075, 1.5, 0.05), v(-0.06, 1.34, 0.06)] },
    ],
    parts: {
      armL: { arm: 'L' }, armR: { arm: 'R' }, coat: { chains: ['coatL', 'coatC', 'coatR'] },
      lockL: { chains: ['lockL'], anchor: 'head' }, lockR: { chains: ['lockR'], anchor: 'head' },
    },
    joined: (a, b, p) => {
      const pair = [a, b].sort().join(' ');
      return (/^arm. body$/.test(pair) && p.y > 1.2) || (pair === 'body coat' && p.y > 0.86) || (/^body lock.$/.test(pair) && p.y > 1.42);
    },
    seed(p, [r, g, b]) {
      const j = this.joints;
      const cloth = b > r * 1.12 && b > g * 1.12;
      for (const k of ['L', 'R'] as const) {
        const arm = path(p, [j[`upperArm${k}`].clone().lerp(j[`foreArm${k}`], 0.5), j[`foreArm${k}`], j[`hand${k}`], j[`fingers${k}`]]);
        const hand = path(p, [j[`hand${k}`], j[`fingers${k}`]]);
        if ((arm < 0.042 || hand < 0.052) && !(cloth && p.y < 0.87) && (hand > 0.052 || (r > g * 1.1 && b < r * 0.95) || arm < 0.035)) return `arm${k}`;
      }
      const leg = Math.min(...(['L', 'R'] as const).map((k) => path(p, [j[`thigh${k}`], j[`shin${k}`], j[`foot${k}`]])));
      if (p.y < 0.86 && p.y > 0.4 && leg > 0.085 && (cloth || (leg > 0.13 && p.z < -0.06))) return 'coat';
      if (p.y < 0.84 && leg < 0.072 && !cloth) return 'body';
      if (p.y > 0.95 && Math.abs(p.x) < 0.09) return 'body';
      if (p.y > 1.32 && p.y < 1.45 && Math.abs(p.x) > 0.045 && Math.abs(p.x) < 0.1 && p.z > 0.03 && b > r * 1.15 && b < 0.45) return p.x > 0 ? 'lockL' : 'lockR';
      return null;
    },
    credit: { title: 'Anime Swordswoman - Image to 3D - SupaVoxel', author: 'Xavi Vidal', license: 'CC BY 4.0',
      url: 'https://sketchfab.com/3d-models/anime-swordswoman-image-to-3d-supavoxel-3f6e6154eaaa4e2d9693c621c8889bb0' },
  },
  {
    id: 'archer', file: 'shrine_maiden_archer.glb', triangles: 40000,
    place: move(-0.02, 0.88, -0.1).multiply(scale(1.76)).multiply(new Matrix4().makeRotationY(-Math.PI / 2)),
    pelvisYaw: 0.4, sole: 0.15, get bow() { return BOW; },
    joints: {
      hips: v(0.015, 1.03, 0.07), spine: v(0.01, 1.13, 0.07), chest: v(0, 1.24, 0.04), neck: v(-0.01, 1.46, -0.04), head: v(-0.01, 1.52, -0.03), top: v(-0.01, 1.72, 0),
      upperArmL: v(0.1, 1.41, -0.1), foreArmL: v(0.21, 1.17, -0.09), handL: v(0.375, 1.075, -0.035), fingersL: v(0.44, 1.05, 0.015),
      upperArmR: v(-0.14, 1.41, -0.06), foreArmR: v(-0.235, 1.18, -0.06), handR: v(-0.385, 1.0, 0), fingersR: v(-0.48, 0.92, 0.02),
      thighL: v(0.085, 0.97, 0.03), shinL: v(0.03, 0.58, -0.07), footL: v(-0.05, 0.15, -0.295), toeL: v(-0.05, 0.05, -0.2),
      thighR: v(-0.055, 0.97, 0.1), shinR: v(-0.005, 0.6, 0.21), footR: v(0.06, 0.15, 0.11), toeR: v(0.07, 0.04, 0.2),
    },
    springs: [
      { name: 'hairC', parent: 'head', points: [v(-0.02, 1.62, -0.17), v(-0.02, 1.35, -0.25), v(-0.02, 1.08, -0.33), v(-0.02, 0.8, -0.38), v(-0.02, 0.5, -0.36)] },
      { name: 'hairL', parent: 'head', points: [v(0.06, 1.5, -0.15), v(0.11, 1.24, -0.24), v(0.15, 0.98, -0.3), v(0.17, 0.7, -0.32)] },
      { name: 'hairR', parent: 'head', points: [v(-0.1, 1.5, -0.15), v(-0.22, 1.24, -0.24), v(-0.35, 0.98, -0.3), v(-0.42, 0.7, -0.32)] },
      { name: 'ribbon', parent: 'head', points: [v(-0.1, 1.68, -0.12), v(-0.2, 1.52, -0.14), v(-0.3, 1.36, -0.15)] },
      { name: 'sleeveL', parent: 'foreArmL', points: [v(0.28, 1.08, -0.08), v(0.275, 0.85, -0.11), v(0.3, 0.61, -0.12), v(0.35, 0.36, -0.12)] },
      { name: 'sleeveR', parent: 'foreArmR', points: [v(-0.29, 1.04, -0.05), v(-0.295, 0.82, -0.06), v(-0.33, 0.58, -0.05), v(-0.39, 0.33, -0.02)] },
    ],
    armSpread: 18,
    parts: {
      armL: { arm: 'L', chains: ['sleeveL'] }, armR: { arm: 'R', chains: ['sleeveR'] },
      hair: { chains: ['hairC', 'hairL', 'hairR'], anchor: 'head' }, ribbon: { chains: ['ribbon'], anchor: 'head' },
      skirt: {}, trim: {}, bow: { bone: 'bow' }, cut: { bone: 'cut' },
    },
    joined: (a, b, p) => {
      const pair = [a, b].sort().join(' ');
      return /^(body (skirt|trim)|skirt trim)$/.test(pair) || (/^arm. body$/.test(pair) && p.y > 1.2) || (/^(body hair|body ribbon|hair ribbon)$/.test(pair) && p.y > 1.5);
    },
    seed(p, c) {
      const [r, g, b] = c;
      if (p.x > 0.1 && Math.abs(p.z - 0.02) < 0.03 && path(p, BOW) < 0.016 && dark(c)) return 'bow';
      if (onString(p, dark(c))) return 'cut';
      const skin = r > 0.5 && r > g * 1.08 && r < g * 1.75 && g > b * 0.95;
      const red = r > g * 2 && r > 0.25;
      const pale = Math.min(r, g, b) > 0.5 && !skin;
      const j = this.joints;
      for (const k of ['L', 'R'] as const) {
        const s = k === 'L' ? 1 : -1;
        const fore = path(p, [j[`foreArm${k}`], j[`hand${k}`]]);
        const arm = Math.min(fore, path(p, [j[`upperArm${k}`].clone().lerp(j[`foreArm${k}`], 0.45), j[`foreArm${k}`]]));
        const hand = path(p, [j[`hand${k}`], j[`fingers${k}`]]);
        if (skin && hand < 0.07) return `arm${k}`;
        if (!dark(c) && !onBow(p) && arm < 0.05) return `arm${k}`;
        // The hanging part of the sleeve.
        if (p.x * s > 0.26 && p.y < 1.0 && p.y > 0.2 && p.z < 0.06 && (pale || red) && !onBow(p)) return `arm${k}`;
      }
      if (p.x > 0.1 && Math.abs(p.z - 0.02) < 0.035 && path(p, BOW) < 0.024 && (dark(c) || red)) return 'bow';
      const head = p.distanceTo(v(-0.01, 1.6, -0.02));
      if (dark(c) && p.y > 0.55 && head > 0.15 && p.z < (p.x < 0 && p.y > 1.15 && p.y < 1.5 ? -0.04 : -0.12)) return 'hair';
      if (p.y > 1.34 && p.x < -0.13 && Math.min(r, g, b) > 0.5 && head > 0.15 && p.z < -0.05 && p.distanceTo(j.upperArmR) > 0.1) return 'ribbon';
      // Gold blossoms and braid on the skirt.
      const blossoms = p.x > -0.17 && p.x < 0.04 && p.z > 0.17;
      if (p.y > 0.86 && p.y < 1.02 && ((r > 0.3 && g > b * 1.27 && p.z > 0.1) || (r > 0.45 && blossoms && g > b * 1.12 && r < g * 1.3 && p.y > 0.885))) return 'skirt';
      const leg = Math.min(path(p, [j.thighL, j.shinL, j.footL]), path(p, [j.thighR, j.shinR, j.footR]));
      if (leg < 0.085 && p.y < 0.84) return 'body';
      if (r > g * 1.12 && g < b * 1.2 && skin && leg < 0.11 && p.y < 1) return 'body';
      if (Math.abs(p.x) < 0.1 && p.y > 1.24 && p.z > -0.08 && !dark(c)) return 'body';
      // Inside of the sleeve, where it lies against the skirt.
      if (pale && p.x < -0.165 && p.z < 0.06 && p.y > 0.75 && p.y < 1.12) return 'armR';
      // Bow and tassels hang in front of the skirt.
      if (Math.abs(p.x - 0.01) < 0.075 && p.y > 1.03 && p.y < 1.13 && p.z > 0.178 && pale) return 'trim';
      if (Math.abs(p.x - 0.01) < 0.12 && p.y > 1.12 && p.y < 1.22 && p.z > 0.172) return 'trim';
      const arms = Math.min(...(['L', 'R'] as const).map((k) => path(p, [j[`upperArm${k}`], j[`foreArm${k}`], j[`hand${k}`]])));
      if (p.y > 1.17 && p.y < 1.3 && Math.abs(p.x) < 0.11 && p.z < 0.15 && !dark(c)) return 'body';
      if (p.y > 0.86 && p.y < 1.12 && p.z < 0.172 + Math.max(0, 1.03 - p.y) && red && arms > 0.1 && ((Math.abs(p.x) < 0.17 && p.y < 1.04) || Math.hypot(p.x - 0.01, p.z - 0.04) < 0.15 + (1.12 - p.y) * 0.2)) return 'skirt';
      return null;
    },
    repaint(p, c, part) {
      // Shadow baked into the sleeve where it used to lie against the skirt.
      if (part === 'armR' && p.x > -0.27 && p.y > 0.8 && p.y < 1.08 && Math.max(...c) < 0.62 && c[0] < c[1] * 1.7) return [0.84, 0.81, 0.85];
      const [r, g, b] = c;
      const shade = (r + g + b) / 3;
      // Only what the skirt covers gets a lining in its own red; thighs and the open slit keep their skin.
      const lining: Rgb | null = p.y > 0.925 - 0.05 * Math.min(1, Math.max(0, (0.02 - p.z) / 0.08)) && !(p.x < -0.09 && p.z > 0.05) ? [shade * 0.62, shade * 0.1, shade * 0.13] : null;
      const thigh = Math.min(segment(p, this.joints.thighL, this.joints.shinL), segment(p, this.joints.thighR, this.joints.shinR));
      const bare = r > 0.42 && r > g * 1.1 && r < g * 1.75 && g < b * 1.28;
      // Light blossoms and braid in front stay as they are.
      if (p.y > 0.86 && p.y < 1.02 && p.z > 0.09 && p.z > 0.17 && p.x > -0.17 && p.x < 0.04 && p.y > 0.89 && r < g * 1.17 && g > b * 1.12) return null;
      if (p.x > 0.15 && p.y > 0.86 && p.y < 1.02 && p.z > 0.02 && (thigh > 0.13 || (thigh > 0.1 && g > b * 1.25))) return null;
      // White that rubbed off from the sleeve onto the side of the skirt.
      if (/^(body|skirt)$/.test(part) && p.y > 0.85 && p.y < 1.09 && p.x < -0.1 && p.z < 0.06 && Math.min(r, g, b) > 0.35 && !bare) return [0.5, 0.09, 0.12];
      if (part === 'skirt' && p.y > 0.85 && p.y < 1.1 && p.x < -0.1 && p.z < (p.y > 0.98 ? 0.08 : 0.13) && r < g * 2 && g < b * 1.28) return bare && p.y < 1 ? lining : [0.5, 0.09, 0.12];
      if (part !== 'body' && !(part !== 'armL' && part !== 'hair' && bare && thigh < 0.18 && p.z < 0.1 && p.y > 0.85 && p.y < 1.02)) return null;
      // Gold embroidery is as light as skin but far yellower.
      const skin = r > 0.42 && r > g * 1.06 && r < g * 1.85 && g > b * 0.9 && g < b * 1.4;
      const upper = Math.min(...(['L', 'R'] as const).map((k) => segment(p, this.joints[`upperArm${k}`], this.joints[`foreArm${k}`])));
      const arm = Math.min(...(['L', 'R'] as const).map((k) => path(p, [this.joints[`upperArm${k}`], this.joints[`foreArm${k}`], this.joints[`hand${k}`], this.joints[`fingers${k}`]])));
      // Under the skirt everything but the red cloth is lining, highlights included.
      const leg = Math.min(segment(p, this.joints.thighL, this.joints.shinL), segment(p, this.joints.thighR, this.joints.shinR));
      if (p.y > 0.85 && p.y < 1.02 && leg < 0.125 && r < g * 2 && g < b * 1.45) return lining;
      if (bare && p.y > 0.85 && p.y < 1.02 && p.z < 0.1) return lining;
      if (!skin || (arm < 0.055 && !(p.z > -0.02 && p.y > 1.17 && p.y < 1.375))) return null;
      // A closed side panel and a lined skirt, so the outfit holds up from every camera angle.
      if (p.y > 1.17 && p.y < 1.375 && (upper > 0.055 || p.z > -0.02) && Math.abs(p.x) < (p.z > -0.02 ? 0.21 : 0.15)) return [shade * 1.16, shade * 1.1, shade * 1.14];
      if (p.y > 0.85 && p.y < 1.13) return lining;
      return null;
    },
    credit: { title: 'Shrine Maiden Archer - Image to 3D - Snapshapy', author: 'Yara Visser', license: 'CC BY 4.0',
      url: 'https://sketchfab.com/3d-models/shrine-maiden-archer-image-to-3d-snapshapy-fbe4ff55cc5c4c869a5524669a23eba1' },
  },
  {
    id: 'wanderer', file: 'Fern_Willow.glb', triangles: 44000, plain: true,
    place: move(0, 0.9, 0).multiply(scale(0.945)),
    pelvisYaw: 0, sole: 0.14, footPitch: { L: 0, R: 20 },
    staff: { grip: v(-0.3, 1.37, 0.139), top: v(-0.312, 1.79, 0.157), foot: v(-0.25, 0.005, 0.117) },
    fist: { grip: v(0.075, 1.085, 0.135), along: v(0.25, 0.9, -0.3), knuckles: v(0.1, 1.105, 0.155) },
    joints: {
      hips: v(-0.005, 1.0, 0.05), spine: v(-0.02, 1.1, 0.06), chest: v(-0.025, 1.22, 0.045), neck: v(0.008, 1.44, 0.01), head: v(0.018, 1.51, 0.02), top: v(0.03, 1.72, 0.01),
      upperArmL: v(0.13, 1.385, 0.02), foreArmL: v(0.262, 1.185, -0.005), handL: v(0.145, 1.09, 0.125), fingersL: v(0.055, 1.11, 0.17),
      upperArmR: v(-0.15, 1.385, 0.01), foreArmR: v(-0.208, 1.185, 0), handR: v(-0.283, 1.325, 0.11), fingersR: v(-0.31, 1.39, 0.15),
      thighL: v(0.085, 0.97, 0.05), shinL: v(0.075, 0.57, 0.055), footL: v(0.035, 0.14, 0.02), toeL: v(0.015, 0.03, 0.12),
      thighR: v(-0.095, 0.97, 0.05), shinR: v(-0.14, 0.59, 0.175), footR: v(-0.1, 0.19, 0), toeR: v(-0.12, 0.04, 0.11),
    },
    springs: [
      { name: 'hairC', parent: 'head', points: [v(0.02, 1.58, -0.09), v(0.01, 1.42, -0.15), v(0, 1.27, -0.2), v(0, 1.12, -0.19)] },
      { name: 'hairL', parent: 'head', points: [v(0.1, 1.56, -0.05), v(0.14, 1.4, -0.11), v(0.19, 1.26, -0.15), v(0.23, 1.12, -0.14)] },
      { name: 'hairR', parent: 'head', points: [v(-0.07, 1.56, -0.05), v(-0.13, 1.4, -0.11), v(-0.19, 1.26, -0.15), v(-0.22, 1.12, -0.14)] },
      { name: 'braidL', parent: 'head', points: [v(0.1, 1.5, 0.07), v(0.105, 1.38, 0.13), v(0.105, 1.27, 0.175), v(0.1, 1.17, 0.185)] },
      { name: 'braidR', parent: 'head', points: [v(-0.065, 1.5, 0.04), v(-0.13, 1.38, 0.045), v(-0.175, 1.27, 0.065), v(-0.18, 1.15, 0.08)] },
      { name: 'capeC', parent: 'chest', points: [v(0, 1.36, -0.08), v(0, 1.24, -0.11), v(0, 1.1, -0.13)] },
      { name: 'capeL', parent: 'chest', points: [v(0.12, 1.34, -0.06), v(0.13, 1.23, -0.09), v(0.12, 1.1, -0.11)] },
      { name: 'capeR', parent: 'chest', points: [v(-0.14, 1.34, -0.06), v(-0.14, 1.23, -0.09), v(-0.12, 1.1, -0.11)] },
    ],
    parts: {
      armL: { arm: 'L' }, armR: { arm: 'R' }, legL: { leg: 'L' }, legR: { leg: 'R' }, staff: { bone: 'staff' },
      hair: { chains: ['hairC', 'hairL', 'hairR'] }, braidL: { chains: ['braidL'] }, braidR: { chains: ['braidR'] },
      cape: { chains: ['capeC', 'capeL', 'capeR'], drape: true },
    },
    joined: (a, b, p) => {
      const pair = [a, b].sort().join(' ');
      return (/^arm. body$/.test(pair) && p.y > 1.27) || (pair === 'body cape' && p.y > 1.33) || /^body leg.$/.test(pair) || (/^arm. cape$/.test(pair) && p.y > 1.3)
        || (pair === 'body hair' && p.y > 1.5) || (/^body braid.$/.test(pair) && p.y > 1.52) || (/^braid. hair$/.test(pair) && p.y > 1.5);
    },
    seed(p, c) {
      const [r, g, b] = c;
      const j = this.joints;
      const rod = this.staff!;
      const off = segment(p, rod.top, rod.foot);
      if (p.x < -0.2 && off < (p.y < 0.15 || p.y > 1.7 ? 0.05 : p.y > 1.31 && p.y < 1.43 ? 0 : p.y > 1.25 && p.y < 1.47 ? 0.017 : 0.03)) return 'staff';
      const blond = r > 0.35 && g > r * 0.765 && b < g * 0.9 && g < r * 0.95;
      const skin = r > 0.45 && g < r * 0.79 && b > g * 0.86;
      const green = g > r * 1.15 && g > b * 1.1;
      if (p.y < 0.8) {
        const [l, k] = (['L', 'R'] as const).map((n) => path(p, [j[`thigh${n}`], j[`shin${n}`], j[`foot${n}`], j[`toe${n}`]]));
        if (p.y < 0.7 || Math.min(l!, k!) < 0.05) return Math.abs(l! - k!) < 0.012 ? null : l! < k! ? 'legL' : 'legR';
      }
      const pale = r > 0.4 && g > r * 0.83 && b > g * 0.94;
      const torso = p.x > -0.19 && p.x < 0.15 && p.y > 1.28 && p.y < 1.43 && p.z > 0.03;
      const sleeve = Math.min(...(['L', 'R'] as const).map((k) => path(p, [j[`upperArm${k}`], j[`foreArm${k}`], j[`hand${k}`]])));
      const braid = (k: 'braidL' | 'braidR') => path(p, this.springs.find((s) => s.name === k)!.points);
      if (pale && sleeve > 0.055 && p.x > -0.2 && p.y > 1.03 && p.y < 1.37) return 'body';
      if (skin && ((torso && sleeve > 0.07) || (p.y < 1.09 && p.z < 0.1 && p.x < 0.16 && p.x > -0.16))) return 'body';
      if (p.y < 1.48) for (const k of ['braidL', 'braidR'] as const) if (braid(k) < (blond ? 0.045 : 0.018)) return k;
      if (green && p.y > 1.05 && p.y < 1.5 && p.z < 0.14) return 'cape';
      if (Math.max(r, g, b) < 0.12 && p.z < 0.01 && p.y > 1.1 && p.y < 1.4) return 'cape';
      if (blond && (p.z < -0.1 || (p.y < 1.5 && p.z < -0.03 && Math.abs(p.x) > 0.2 && p.y < 1.25)) && p.y > 1.05 && p.y < 1.56) return 'hair';
      for (const k of ['L', 'R'] as const) {
        const arm = path(p, [j[`upperArm${k}`].clone().lerp(j[`foreArm${k}`], 0.55), j[`foreArm${k}`], j[`hand${k}`]]);
        const hand = path(p, [j[`hand${k}`], j[`fingers${k}`]]);
        if (!blond && !green && arm < 0.05) return `arm${k}`;
        if (hand < (k === 'R' ? 0.06 : skin && p.z > 0.14 ? 0.04 : 0.025)) return `arm${k}`;
      }
      if (blond && p.y > 1.4 && p.y < 1.53 && Math.hypot(p.x - 0.018, p.z - 0.02) > 0.09 && p.z < 0) return 'hair';
      if (p.y > 1.56 || p.y < 1.05) return 'body';
      if (Math.abs(p.x + 0.03) < 0.1 && p.z > 0.06 && p.y < 1.36 && !blond) return 'body';
      if (p.y > 1.46 && p.z > 0.05 && skin) return 'body';
      return null;
    },
    under(p, part) {
      if (part === 'hair') return [0.6, 0.48, 0.4];
      if (part === 'cape') return p.y < 1.47 ? [0.2, 0.28, 0.18] : null;
      if (part !== 'body' || p.y > 1.42 || p.y < 0.98 || p.x < -0.22) return null;
      if (p.y > 1.352 - (Math.abs(p.x + 0.03) > 0.1 ? Math.max(0, 0.15 - p.z) * 0.55 : 0)) return [0.8, 0.61, 0.57];
      if (p.y > 1.19) return [0.75, 0.68, 0.66];
      if (p.y > (p.z > 0.14 ? 1.125 : 1.138)) return [0.19, 0.15, 0.13];
      // The high cut over the left hip, which the hand rests on.
      const edge = Math.min(1.1, 1.05 + (p.x - 0.07) * 0.8);
      return p.x > 0.06 && p.y < edge - Math.max(0, 0.05 - p.z) ** 2 * 12 ? [0.75, 0.57, 0.56] : [0.75, 0.68, 0.66];
    },
    repaint(p, c, part) {
      const [r, g, b] = c;
      const light = (r + g + b) / 3;
      // Where hair lay on the cape its colour rubbed off, and the other way round.
      if (part === 'cape' && p.z < -0.01 && p.y < 1.47 && g < r * 1.08 && light > 0.13) return [0.14 + light * 0.11, 0.2 + light * 0.14, 0.12 + light * 0.1];
      if (part === 'hair' && (g > r * 1.02 || light < 0.16 || b > g * 0.95)) return [0.44 + light * 0.3, 0.35 + light * 0.26, 0.28 + light * 0.22];
      return null;
    },
    credit: { title: 'FENWILLOW // The Meadowlight Wanderer', author: '6', license: 'CC BY 4.0',
      url: 'https://sketchfab.com/3d-models/fenwillow-the-meadowlight-wanderer-e71b5a8e823547e981a5b035959be275' },
  },
  {
    id: 'swordsman', file: 'white_swordsman.glb', triangles: 42000, plain: true,
    place: move(0, 0.91, 0).multiply(scale(1.82)).multiply(new Matrix4().makeRotationY(-Math.PI / 2)),
    pelvisYaw: 0, sole: 0.13, headYaw: -0.62,
    blade: { grip: v(-0.352, 0.917, 0.027), pommel: v(-0.205, 1.125, -0.15), tip: v(-0.7, 0.13, 0.49), edge: v(0.05, 0.5, 0.86) },
    joints: {
      hips: v(-0.03, 1.02, 0.07), spine: v(-0.03, 1.13, 0.075), chest: v(-0.025, 1.27, 0.06), neck: v(-0.02, 1.55, 0.03), head: v(-0.025, 1.625, 0.05), top: v(-0.03, 1.8, 0.07),
      upperArmL: v(0.155, 1.475, 0.005), foreArmL: v(0.245, 1.225, 0.01), handL: v(0.298, 1.015, 0.065), fingersL: v(0.305, 0.88, 0.1),
      upperArmR: v(-0.195, 1.475, 0.03), foreArmR: v(-0.285, 1.225, 0.015), handR: v(-0.366, 1.01, 0.045), fingersR: v(-0.378, 0.88, 0.07),
      thighL: v(0.055, 0.96, 0.05), shinL: v(0.08, 0.55, 0.045), footL: v(0.077, 0.13, -0.045), toeL: v(0.125, 0.025, 0.1),
      thighR: v(-0.115, 0.96, 0.09), shinR: v(-0.19, 0.55, 0.16), footR: v(-0.265, 0.13, 0.145), toeR: v(-0.315, 0.025, 0.29),
    },
    springs: [
      { name: 'tassel', parent: 'sword', points: [v(-0.215, 1.1, -0.155), v(-0.215, 1.0, -0.157), v(-0.215, 0.905, -0.158)] },
      { name: 'robeC', parent: 'hips', points: [v(-0.03, 1.08, -0.05), v(-0.03, 0.88, -0.11), v(-0.03, 0.66, -0.2), v(0, 0.45, -0.26)] },
      { name: 'robeL', parent: 'hips', points: [v(0.15, 1.06, 0.03), v(0.21, 0.82, 0), v(0.28, 0.56, -0.03), v(0.33, 0.25, -0.06)] },
      { name: 'robeR', parent: 'hips', points: [v(-0.2, 1.06, 0.06), v(-0.25, 0.82, 0.03), v(-0.33, 0.56, -0.01), v(-0.37, 0.25, -0.06)] },
      { name: 'sashL', parent: 'hips', points: [v(0.2, 0.95, -0.02), v(0.36, 0.73, -0.12), v(0.63, 0.52, -0.34)] },
      { name: 'sashR', parent: 'hips', points: [v(-0.26, 0.9, 0.06), v(-0.34, 0.72, -0.08), v(-0.38, 0.6, -0.3)] },
    ],
    parts: {
      armL: { arm: 'L' }, armR: { arm: 'R' }, legL: { leg: 'L' }, legR: { leg: 'R' }, sword: { bone: 'sword' }, tassel: { chains: ['tassel'] }, collar: { bone: 'chest' },
      coat: { chains: ['robeC', 'robeL', 'robeR', 'sashL', 'sashR'] },
    },
    joined: (a, b, p) => {
      const pair = [a, b].sort().join(' ');
      return (/^arm. body$/.test(pair) && p.y > 1.36) || (pair === 'body coat' && p.y > 0.97) || /^body leg.$/.test(pair) || pair === 'sword tassel' || (pair === 'body collar' && p.y < 1.56) || (/^arm. collar$/.test(pair) && p.y < 1.56);
    },
    seed(p, [r, g, b]) {
      const j = this.joints;
      const k = this.blade!;
      const guard = v(-0.395, 0.86, 0.09);
      const along = p.clone().sub(k.pommel).dot(guard.clone().sub(k.pommel)) / guard.distanceToSquared(k.pommel);
      if (p.x < -0.36 && p.y < 0.85 && path(p, [guard, v(-0.458, 0.749, 0.161), v(-0.56, 0.548, 0.301), v(-0.64, 0.352, 0.41), k.tip]) < 0.032) return 'sword';
      if (p.distanceTo(guard) < 0.075 && p.y < 0.895 && Math.abs(p.clone().sub(guard).dot(guard.clone().sub(k.pommel).normalize())) < 0.024) return 'sword';
      if (p.x < -0.315 && p.y > 0.895 && p.y < 1.03) return 'armR';
      if (segment(p, k.pommel, guard) < 0.026 && along < 0.52) return 'sword';
      if (p.x < -0.18 && p.x > -0.25 && p.z < -0.125 && p.y < 1.09 && p.y > 0.89) return 'tassel';
      for (const n of ['L', 'R'] as const) {
        const arm = path(p, [j[`upperArm${n}`].clone().lerp(j[`foreArm${n}`], 0.35), j[`foreArm${n}`], j[`hand${n}`]]);
        const hand = path(p, [j[`hand${n}`], j[`fingers${n}`]]);
        if (arm < 0.062 && p.y > 1.06) return `arm${n}`;
        if (arm < 0.05 || hand < (n === 'L' ? 0.062 : 0.045) || (n === 'L' && hand < 0.085 && p.x > 0.235)) return `arm${n}`;
      }
      const red = r > 0.12 && r > g * 2;
      if (p.y > 1.2 && p.y < 1.42 && p.x > 0.162) return 'armL';
      if (p.y > 1.2 && p.y < 1.42 && p.x < -0.2 && p.z < 0.09) return 'armR';
      if (p.y > 1.14 && p.y < 1.44 && p.x > -0.165 && p.x < 0.125) return 'body';
      if (p.y > 1.64) return 'body';
      // The collar stands off the neck.
      if (p.y > 1.5 && p.y < 1.63) {
        const off = Math.hypot(p.x + 0.02, p.z - 0.045);
        if (r > 0.45 && r > b * 1.12 && off < 0.085) return 'body';
        if (off > 0.105 || p.z < -0.01) return p.y > 1.55 ? 'collar' : null;
      }
      if (p.y < 1.12) {
        const [l, q] = (['L', 'R'] as const).map((n) => path(p, [j[`thigh${n}`], j[`shin${n}`], j[`foot${n}`], j[`toe${n}`]]));
        const near = Math.min(l!, q!);
        const thick = (p.y > 0.8 ? 0.105 : p.y > 0.5 ? 0.083 : p.y > 0.33 ? 0.088 : 0.07) + (q! < l! && p.y > 0.58 && p.z > 0.12 ? 0.02 : 0);
        if (p.y < 0.1) return p.x > -0.1 ? 'legL' : 'legR';
        if (red && p.y < 0.95 && p.z < 0.15 && near > thick - 0.02) return 'coat';
        if (near > thick + 0.03 && (p.y < 1.0 || p.z < -0.02)) return p.z > 0.2 && p.y > 0.86 && p.x > -0.18 && p.x < 0.05 ? 'body' : 'coat';
        if (near < thick - 0.012 && p.y < 0.86) return l! < q! ? 'legL' : 'legR';
        if (p.y > 0.86 && p.z > 0.11 && p.x > -0.14 && p.x < 0.12) return 'body';
      }
      return null;
    },
    credit: { title: 'White-Haired Swordsman - Image to 3D - Snapshapy', author: 'Lars Keller', license: 'CC BY 4.0',
      url: 'https://sketchfab.com/3d-models/white-haired-swordsman-image-to-3d-snapshapy-207fa4fd788f43e0b45f68a80410521d' },
  },
  {
    id: 'priestess', file: 'moon_priestess.glb', triangles: 46000, plain: true,
    place: move(0, 0.86, 0).multiply(scale(1.72)).multiply(new Matrix4().makeRotationY(-Math.PI / 2)),
    pelvisYaw: 0, sole: 0.14,
    staff: { grip: v(-0.383, 1.2, 0.246), top: v(-0.402, 1.66, 0.237), foot: v(-0.35, 0.37, 0.253) }, rod: 0.0165,
    fist: { grip: v(0.452, 1.03, 0.15), along: v(0.55, -0.25, -0.75), knuckles: v(0.462, 1.01, 0.14) },
    joints: {
      hips: v(0.01, 0.98, 0.06), spine: v(0.012, 1.08, 0.065), chest: v(0.015, 1.2, 0.05), neck: v(0.022, 1.42, 0.02), head: v(0.022, 1.49, 0.025), top: v(0.02, 1.7, 0.02),
      upperArmL: v(0.15, 1.375, 0), foreArmL: v(0.248, 1.17, -0.005), handL: v(0.4, 1.04, 0.1), fingersL: v(0.495, 0.995, 0.168),
      upperArmR: v(-0.115, 1.375, 0.01), foreArmR: v(-0.215, 1.18, 0.03), handR: v(-0.345, 1.16, 0.19), fingersR: v(-0.385, 1.205, 0.25),
      thighL: v(0.095, 0.94, 0.04), shinL: v(0.075, 0.53, 0.01), footL: v(0.04, 0.14, -0.08), toeL: v(0.065, 0.02, 0.02),
      thighR: v(-0.07, 0.94, 0.08), shinR: v(-0.055, 0.53, 0.15), footR: v(-0.033, 0.14, 0.175), toeR: v(-0.045, 0.02, 0.29),
    },
    springs: [
      { name: 'hairC', parent: 'head', points: [v(0.02, 1.52, -0.1), v(0.02, 1.34, -0.14), v(0.02, 1.15, -0.2), v(0.02, 0.9, -0.21)] },
      { name: 'hairL', parent: 'head', points: [v(0.1, 1.5, -0.07), v(0.19, 1.33, -0.14), v(0.26, 1.16, -0.2), v(0.2, 0.95, -0.21)] },
      { name: 'hairR', parent: 'head', points: [v(-0.06, 1.5, -0.07), v(-0.15, 1.33, -0.14), v(-0.2, 1.16, -0.2), v(-0.15, 0.95, -0.21)] },
      { name: 'ribbon', parent: 'head', points: [v(0.1, 1.57, -0.1), v(0.16, 1.5, -0.16), v(0.21, 1.45, -0.2)] },
      { name: 'sleeveL', parent: 'foreArmL', points: [v(0.33, 1.06, 0.03), v(0.35, 0.86, 0.02), v(0.4, 0.64, 0), v(0.45, 0.42, -0.08)] },
      { name: 'sleeveR', parent: 'foreArmR', points: [v(-0.28, 1.12, 0.11), v(-0.31, 0.9, 0.12), v(-0.36, 0.7, 0.08), v(-0.42, 0.52, 0.01)] },
      { name: 'robeC', parent: 'hips', points: [v(0.01, 0.95, -0.07), v(0.01, 0.7, -0.14), v(0.01, 0.45, -0.22), v(0.01, 0.17, -0.27)] },
      { name: 'robeL', parent: 'hips', points: [v(0.17, 0.95, 0.03), v(0.23, 0.7, 0.01), v(0.3, 0.45, -0.02), v(0.35, 0.14, -0.05)] },
      { name: 'robeR', parent: 'hips', points: [v(-0.14, 0.95, 0.05), v(-0.21, 0.7, 0.04), v(-0.28, 0.45, 0), v(-0.35, 0.14, -0.05)] },
      { name: 'panelL', parent: 'hips', points: [v(0.14, 0.95, 0.16), v(0.19, 0.7, 0.18), v(0.25, 0.45, 0.18), v(0.3, 0.12, 0.17)] },
      { name: 'panelR', parent: 'hips', points: [v(-0.08, 0.95, 0.18), v(-0.13, 0.7, 0.2), v(-0.19, 0.45, 0.21), v(-0.26, 0.12, 0.21)] },
      { name: 'tab', parent: 'hips', points: [v(0.065, 1.08, 0.2), v(0.07, 0.92, 0.215), v(0.075, 0.74, 0.215)] },
      { name: 'capeC', parent: 'chest', points: [v(0.02, 1.38, -0.06), v(0.02, 1.28, -0.08), v(0.02, 1.2, -0.09)] },
    ],
    armSpread: 14,
    parts: {
      armL: { arm: 'L', chains: ['sleeveL'] }, armR: { arm: 'R', chains: ['sleeveR'] }, legL: { leg: 'L' }, legR: { leg: 'R' }, staff: { bone: 'staff' },
      hair: { chains: ['hairC', 'hairL', 'hairR'] }, ribbon: { chains: ['ribbon'] }, robe: { chains: ['robeC', 'robeL', 'robeR', 'panelL', 'panelR'] }, tab: { chains: ['tab'] },
      cape: { chains: ['capeC'], drape: true },
    },
    joined: (a, b, p) => {
      const pair = [a, b].sort().join(' ');
      return (/^arm. body$/.test(pair) && p.y > 1.27) || (/^arm. cape$/.test(pair) && p.y > 1.33) || (pair === 'body cape' && p.y > 1.3) || (pair === 'body robe' && p.y > 0.9) || (pair === 'body tab' && p.y > 0.98) || (pair === 'robe tab' && p.y > 0.98)
        || /^body leg.$/.test(pair) || (/^(body hair|body ribbon|hair ribbon)$/.test(pair) && p.y > 1.47);
    },
    seed(p, [r, g, b]) {
      const j = this.joints;
      const rod = this.staff!;
      const off = segment(p, rod.top, rod.foot);
      if (p.x < -0.27 && p.y > 1.27 && p.z > 0.13) return 'staff';
      if (off < (p.y < 0.52 ? 0.04 : p.y > 1.13 && p.y < 1.25 ? 0 : 0.021) && p.z > 0.2) return 'staff';
      const skin = r > 0.5 && r > b * 1.03 && g < r * 0.9;
      for (const n of ['L', 'R'] as const) {
        const s = n === 'L' ? 1 : -1;
        if (path(p, [j[`hand${n}`], j[`fingers${n}`]]) < 0.07 && skin) return `arm${n}`;
        const arm = path(p, [j[`upperArm${n}`].clone().lerp(j[`foreArm${n}`], 0.75), j[`foreArm${n}`], j[`hand${n}`]]);
        if (arm < 0.06 && p.y < 1.2 && p.z > -0.09) return `arm${n}`;
        // The hanging part of the sleeve, clear of the robe.
        const edge = Math.max(0.215, 0.235 + (0.7 - p.y) * 0.5) + 0.017 + 0.01 * s;
        if (p.x * s > edge && p.y < 1.1 && p.y > 0.37 && p.z > -0.13 && p.z < 0.23) return `arm${n}`;
      }
      const violet = b > r * 1.45 && r < 0.5;
      if (p.y > 1.42 && p.y < 1.62 && p.z < -0.09 && violet) return 'ribbon';
      if (p.y > 0.86 && p.y < 1.47 && p.z < -0.115) return 'hair';
      if (p.y > 1.02 && p.y < 1.45 && Math.abs(p.x - 0.02) > 0.24 && p.z < -0.07) return 'hair';
      if (p.y > 1.5) return 'body';
      const mid = Math.abs(p.x - 0.02);
      if (p.y > 1.27 && p.y < 1.385 && mid > 0.12 && mid < 0.21 && p.z > -0.07) return 'cape';
      if (p.y > 1.29 && p.y < 1.36 && p.z < -0.03 && p.z > -0.09) return 'cape';
      if (p.y > 1.02 && p.y < 1.4 && mid < 0.085 && p.z > 0.05) return 'body';
      if (p.y > 1.0 && p.y < 1.2 && mid < 0.1 && p.z < 0) return 'body';
      if (p.y < 0.9) {
        if (p.y < 0.09) return p.z > 0.12 && p.x < 0.015 && p.x > -0.1 ? 'legR' : p.z < 0.1 && p.x > -0.005 && p.x < 0.13 ? 'legL' : null;
        const [l, q] = (['L', 'R'] as const).map((n) => path(p, [j[`thigh${n}`], j[`shin${n}`], j[`foot${n}`]]));
        const near = Math.min(l!, q!);
        if (p.y > 0.735 && p.z > 0.2 && Math.abs(p.x - 0.072) < 0.055) return 'tab';
        if (near < (p.y > 0.32 ? 0.085 : 0.05)) return l! < q! ? 'legL' : 'legR';
        if (near > (p.y > 0.32 ? 0.115 : 0.08)) return 'robe';
      }
      return null;
    },
    credit: { title: 'Moonlit Temple Priestess - Image to STL - Snapshapy', author: 'Gil Weber', license: 'CC BY 4.0',
      url: 'https://sketchfab.com/3d-models/moonlit-temple-priestess-image-to-stl-aada0a9e806c449992311899b5ee7a4e' },
  },
];

export const BOW = [v(0.55, 1.756, 0.02), v(0.503, 1.59, 0.02), v(0.522, 1.41, 0.02), v(0.486, 1.2, 0.02), v(0.418, 0.97, 0.02), v(0.387, 0.747, 0.02), v(0.292, 0.443, 0.02), v(0.182, 0.19, 0.02), v(0.142, 0.02, 0.02)];
function onBow(p: Vector3): boolean {
  return p.x > 0.1 && Math.abs(p.z - 0.02) < 0.035 && path(p, BOW) < 0.032;
}
/** The scanned strings are broken; they are cut away and replaced by one clean string. */
function onString(p: Vector3, black: boolean): boolean {
  if (p.x < 0.12) return false;
  const flat = v(p.x, p.y, 0);
  return (p.z > -0.02 && p.z < 0.05 && segment(flat, v(0.486, 1.578, 0), v(0.153, 0.166, 0)) < (black && (p.y < 0.96 || p.y > 1.16) ? 0.026 : 0.009))
    || (p.x > 0.2 && p.y > 1.31 && segment(flat, v(0.55, 1.756, 0), v(0.173, 1.307, 0)) < 0.014);
}
