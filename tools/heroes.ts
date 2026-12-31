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
  /** Half pelvis, half legs. */
  skirt?: boolean;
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
  part(p: Vector3, color: Rgb, n: Vector3): Part | null;
  /** Centre line of a bow to sling across the back. */
  bow?: Vector3[];
  /** Optional repaint of the baked colour, given surface position. */
  repaint?(p: Vector3, color: Rgb): Rgb | null;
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
    part(p, [r, g, b]) {
      const cloth = b > r * 1.12 && b > g * 1.12;
      // The coat hangs behind and beside the legs.
      const leg = Math.min(...(['L', 'R'] as const).map((k) => segment(p, this.joints[`thigh${k}`], this.joints[`shin${k}`])));
      const legLow = Math.min(...(['L', 'R'] as const).map((k) => segment(p, this.joints[`shin${k}`], this.joints[`foot${k}`])));
      const arm = Math.min(...(['L', 'R'] as const).map((k) => path(p, [this.joints[`foreArm${k}`], this.joints[`hand${k}`], this.joints[`fingers${k}`]])));
      const outside = leg > 0.088 && legLow > 0.075;
      // By colour near the hands, which touch the coat in the source.
      const coat = arm > 0.06 ? p.z < -0.075 || Math.abs(p.x) > 0.2 || cloth : cloth && p.y < 0.87;
      if (p.y < 0.94 && p.y > 0.4 && coat && outside) return { chains: ['coatL', 'coatC', 'coatR'] };
      if (p.y > 1.3 && p.y < 1.47 && Math.abs(p.x) > 0.045 && p.z > 0.025 && b > r * 1.15 && b < 0.45) return { chains: [p.x > 0 ? 'lockL' : 'lockR'], anchor: 'head' };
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
      { name: 'sleeveL', parent: 'foreArmL', points: [v(0.28, 1.08, -0.08), v(0.27, 0.78, -0.12), v(0.34, 0.38, -0.12)] },
      { name: 'sleeveR', parent: 'foreArmR', points: [v(-0.29, 1.04, -0.05), v(-0.3, 0.75, -0.06), v(-0.38, 0.35, -0.02)] },
    ],
    part(p, c, _n) {
      const [r, g, b] = c;
      if (onString(p, dark(c))) return { bone: 'cut' };
      if (onBow(p) && !(r > 0.6 && r < g * 1.6)) return { bone: 'bow' };
      const head = p.distanceTo(v(-0.01, 1.6, -0.02));
      const armL = path(p, [this.joints.upperArmL, this.joints.foreArmL, this.joints.handL, this.joints.fingersL]);
      const armR = path(p, [this.joints.upperArmR, this.joints.foreArmR, this.joints.handR, this.joints.fingersR]);
      const leg = Math.min(path(p, [this.joints.thighL, this.joints.shinL, this.joints.footL]), path(p, [this.joints.thighR, this.joints.shinR, this.joints.footR]));
      if (dark(c) && p.y > 0.2 && head > 0.15 && (p.z < -0.11 || p.y > 1.15 || (leg > 0.1 && Math.abs(p.x) > 0.2))) return { chains: ['hairC', 'hairL', 'hairR'], anchor: 'head' };
      if (p.y > 1.3 && p.x < -0.1 && Math.min(r, g, b) > 0.45 && head > 0.13 && p.z < -0.02 && armR > 0.07) return { chains: ['ribbon'], anchor: 'head' };
      const side = Math.abs(p.x) > (p.y > 0.85 ? 0.215 : 0.15);
      if (side && p.y < 1.12 && p.y > 0.2 && Math.min(armL, armR) > 0.055 && (p.y > 0.95 || leg > 0.095)) return { chains: [p.x > 0 ? 'sleeveL' : 'sleeveR'] };
      const skin = r > 0.5 && r > g * 1.08 && r < g * 1.75;
      if (p.y > 0.86 && p.y < 1.06 && !skin && !dark(c) && Math.min(armL, armR) > 0.05) return { skirt: true };
      return null;
    },
    repaint(p, c) {
      const [r, g, b] = c;
      const skin = r > 0.5 && r > g * 1.08 && r < g * 1.75 && g > b * 0.95;
      const arm = Math.min(...(['L', 'R'] as const).map((k) => path(p, [this.joints[`upperArm${k}`], this.joints[`foreArm${k}`], this.joints[`hand${k}`], this.joints[`fingers${k}`]])));
      if (!skin || Math.abs(p.x) > 0.24 || arm < 0.055) return null;
      const shade = (r + g + b) / 3;
      // A closed side panel and shorts, so the outfit holds up from every camera angle.
      if (p.y > 1.17 && p.y < 1.375) return [shade * 1.12, shade * 1.1, shade * 1.1];
      if (p.y > 0.85 && p.y < 1.13) return [shade * 0.42, shade * 0.07, shade * 0.08];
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
