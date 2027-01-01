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
