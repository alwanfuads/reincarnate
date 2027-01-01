import { readFileSync } from 'node:fs';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { SIDES, armDir, type Legs, type Pose } from './clips.ts';

/**
 * Carries recordings of real martial artists over to the heroes' skeleton.
 * Source: Carnegie Mellon University Graphics Lab motion capture database, as BVH.
 */
interface SourceBone { name: string; parent: number; offset: Vector3; channels: string[] }
interface Recording { bones: SourceBone[]; dt: number; frames: number[][] }

const D = Math.PI / 180;
const AXIS = { X: new Vector3(1, 0, 0), Y: new Vector3(0, 1, 0), Z: new Vector3(0, 0, 1) } as const;
const UP = AXIS.Y;
const DOWN = new Vector3(0, -1, 0);

const cache = new Map<string, Recording>();
function read(file: string): Recording {
  const have = cache.get(file);
  if (have) return have;
  const [head, motion] = readFileSync(file, 'utf8').split('MOTION') as [string, string];
  const bones: SourceBone[] = [];
  const stack: number[] = [];
  let last = -1;
  for (const line of head.split('\n')) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'ROOT' || w[0] === 'JOINT' || w[0] === 'End') {
      const parent = stack.at(-1) ?? -1;
      bones.push({ name: w[0] === 'End' ? `${bones[parent]!.name}End` : w[1]!, parent, offset: new Vector3(), channels: [] });
      last = bones.length - 1;
    } else if (w[0] === '{') stack.push(last);
    else if (w[0] === '}') stack.pop();
    else if (w[0] === 'OFFSET') bones[stack.at(-1)!]!.offset.set(+w[1]!, +w[2]!, +w[3]!);
    else if (w[0] === 'CHANNELS') bones[stack.at(-1)!]!.channels = w.slice(2);
  }
  const lines = motion.trim().split('\n');
  const rec = { bones, dt: Number(lines[1]!.split(':')[1]), frames: lines.slice(2).map((l) => l.trim().split(/\s+/).map(Number)) };
  cache.set(file, rec);
  return rec;
}

interface Body { turn: Map<string, Quaternion>; at: Map<string, Vector3> }
/** World placement of every source bone at a moment, between frames if need be. */
function bodyAt(r: Recording, t: number): Body {
  const f = Math.max(1, Math.min(r.frames.length - 1.001, t / r.dt));
  const [a, b, k] = [r.frames[Math.floor(f)]!, r.frames[Math.floor(f) + 1]!, f % 1];
  const turn: Quaternion[] = [];
  const at: Vector3[] = [];
  let c = 0;
  for (const bone of r.bones) {
    const q = [new Quaternion(), new Quaternion()] as const;
    const shift = bone.offset.clone();
    for (const ch of bone.channels) {
      const [u, v] = [a[c]!, b[c]!];
      c++;
      const axis = ch[0] as 'X' | 'Y' | 'Z';
      if (ch.endsWith('position')) {
        if (bone.parent < 0) shift[axis.toLowerCase() as 'x'] = u + (v - u) * k;
      } else {
        q[0].multiply(new Quaternion().setFromAxisAngle(AXIS[axis], u * D));
        q[1].multiply(new Quaternion().setFromAxisAngle(AXIS[axis], v * D));
      }
    }
    const local = q[0].slerp(q[1], k);
    if (bone.parent < 0) {
      turn.push(local);
      at.push(shift);
    } else {
      turn.push(turn[bone.parent]!.clone().multiply(local));
      at.push(shift.applyQuaternion(turn[bone.parent]!).add(at[bone.parent]!));
    }
  }
  return { turn: new Map(r.bones.map((x, i) => [x.name, turn[i]!])), at: new Map(r.bones.map((x, i) => [x.name, at[i]!])) };
}

export const BONES = ['hips', 'spine', 'chest', 'neck', 'head',
  ...SIDES.flatMap(([s]) => [`upperArm${s}`, `foreArm${s}`, `hand${s}`, `thigh${s}`, `shin${s}`, `foot${s}`])];
const PARENT: Record<string, string | null> = { hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck' };
for (const [s] of SIDES) Object.assign(PARENT, { [`upperArm${s}`]: 'chest', [`foreArm${s}`]: `upperArm${s}`, [`hand${s}`]: `foreArm${s}`, [`thigh${s}`]: 'hips', [`shin${s}`]: `thigh${s}`, [`foot${s}`]: `shin${s}` });

/** Turns in world space from a pose's turns relative to each parent. */
export function worldTurns(q: Record<string, Quaternion>): Record<string, Quaternion> {
  const out: Record<string, Quaternion> = {};
  for (const b of BONES) out[b] = PARENT[b] ? out[PARENT[b]!]!.clone().multiply(q[b]!) : q[b]!.clone();
  return out;
}
const localTurns = (w: Record<string, Quaternion>): Record<string, Quaternion> =>
  Object.fromEntries(BONES.map((b) => [b, PARENT[b] ? w[PARENT[b]!]!.clone().invert().multiply(w[b]!) : w[b]!.clone()]));

/** Height of the lowest point of both feet and knees under the pelvis, when the body is turned like this. */
export function lowest(world: Record<string, Quaternion>, l: Legs, hipWidth = 0.085): number {
  let low = Infinity;
  for (const [s, side] of SIDES) {
    const p = new Vector3(hipWidth * side, -(l.drop ?? 0), 0).applyQuaternion(world.hips!);
    p.add(DOWN.clone().multiplyScalar(l.thigh).applyQuaternion(world[`thigh${s}`]!));
    low = Math.min(low, p.y - 0.07);
    p.add(DOWN.clone().multiplyScalar(l.shin).applyQuaternion(world[`shin${s}`]!));
    for (const z of [0.13, -0.05]) low = Math.min(low, p.y + new Vector3(0, -l.sole, z).applyQuaternion(world[`foot${s}`]!).y);
  }
  return low + (l.drop ?? 0);
}

export interface Take {
  /** Recording, such as `135_01`. */
  from: string;
  /** Moments of the recording, in seconds, and when they happen in the clip. */
  beats: readonly (readonly [source: number, clip: number])[];
  /** Moment of the recording whose heading becomes straight ahead, and a correction in degrees. */
  face: number;
  turn?: number;
  /** How far movements go beyond what was recorded; 1 keeps them. */
  boost?: number;
  /** Multiplies how high jumps rise. */
  leap?: number;
  /** Share of the travel over the floor that is kept. */
  travel?: number;
  mirror?: boolean;
}

/** Smooth, never running backwards: cubic through the beats with limited slopes. */
function warp(beats: Take['beats'], t: number): number {
  const n = beats.length;
  const slope = (i: number) => (beats[i + 1]![0] - beats[i]![0]) / (beats[i + 1]![1] - beats[i]![1]);
  const tangent = (i: number): number => {
    if (i === 0) return slope(0);
    if (i === n - 1) return slope(n - 2);
    const [a, b] = [slope(i - 1), slope(i)];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  let i = 0;
  while (i < n - 2 && t > beats[i + 1]![1]) i++;
  const [a, b] = [beats[i]!, beats[i + 1]!];
  const h = b[1] - a[1];
  const k = Math.min(1, Math.max(0, (t - a[1]) / h));
  return (2 * k ** 3 - 3 * k * k + 1) * a[0] + (k ** 3 - 2 * k * k + k) * h * tangent(i) + (3 * k * k - 2 * k ** 3) * b[0] + (k ** 3 - k * k) * h * tangent(i + 1);
}

/** Weighted mean of nearby turns; close enough for small differences. */
function soften(list: Quaternion[], i: number, reach: number): Quaternion {
  const sum = new Quaternion(0, 0, 0, 0);
  const mid = list[i]!;
  for (let j = Math.max(0, i - reach * 2); j <= Math.min(list.length - 1, i + reach * 2); j++) {
    const q = list[j]!;
    const w = Math.exp(-(((j - i) / reach) ** 2)) * (q.dot(mid) < 0 ? -1 : 1);
    sum.set(sum.x + q.x * w, sum.y + q.y * w, sum.z + q.z * w, sum.w + q.w * w);
  }
  return sum.normalize();
}
const SWAP = (n: string) => n.replace(/^(Left|Right|L(?=Hip)|R(?=Hip))/, (m) => ({ Left: 'Right', Right: 'Left', L: 'R', R: 'L' })[m]!);

/** One recording as poses for a hero. */
export function retarget(folder: string, take: Take, legs: Legs, spread: number, fps: number): Pose[] {
  const rec = read(`${folder}/${take.from.split('_')[0]!.padStart(3, '0')}/${take.from}.bvh`);
  const offset = (name: string) => rec.bones.find((b) => b.name === name)!.offset.clone().normalize();
  const fit = (to: Vector3, from: Vector3) => new Quaternion().setFromUnitVectors(from, to);
  // Turn from each target bone's neutral direction to the source bone's.
  const fix: Record<string, [string, Quaternion]> = {
    hips: ['Hips', new Quaternion()], spine: ['Spine', new Quaternion()], chest: ['Spine1', new Quaternion()], neck: ['Neck1', new Quaternion()], head: ['Head', new Quaternion()],
  };
  for (const [s, side] of SIDES) {
    const n = s === 'L' ? 'Left' : 'Right';
    fix[`upperArm${s}`] = [`${n}Arm`, fit(offset(`${n}ForeArm`), armDir(side))];
    fix[`foreArm${s}`] = [`${n}ForeArm`, fit(offset(`${n}Hand`), armDir(side))];
    fix[`hand${s}`] = [`${n}Hand`, fit(offset(`${n}Hand`), armDir(side))];
    fix[`thigh${s}`] = [`${n}UpLeg`, fit(offset(`${n}Leg`), DOWN)];
    fix[`shin${s}`] = [`${n}Leg`, fit(offset(`${n}Foot`), DOWN)];
    fix[`foot${s}`] = [`${n}Foot`, new Quaternion()];
  }
  const size = (name: string) => rec.bones.find((b) => b.name === name)!.offset.length();
  const scale = (legs.thigh + legs.shin) / (size('LeftLeg') + size('LeftFoot'));
  const flip = new Matrix4().makeScale(-1, 1, 1);
  const see = (t: number): Body => {
    const b = bodyAt(rec, t);
    if (!take.mirror) return b;
    const m = new Matrix4();
    return {
      turn: new Map([...b.turn].map(([k, q]) => [SWAP(k), new Quaternion().setFromRotationMatrix(m.makeRotationFromQuaternion(q).premultiply(flip).multiply(flip))])),
      at: new Map([...b.at].map(([k, p]) => [SWAP(k), new Vector3(-p.x, p.y, p.z)])),
    };
  };
  const ahead = AXIS.Z.clone().applyQuaternion(see(take.face).turn.get('Hips')!);
  const heading = new Quaternion().setFromAxisAngle(UP, -Math.atan2(ahead.x, ahead.z) + (take.turn ?? 0) * D);

  // Where the floor is for each foot point: the lowest it gets in the whole recording's stretch.
  const feet = ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase'];
  const floor = Object.fromEntries(feet.map((n) => [n, Infinity]));
  for (let t = 0.2; t < rec.frames.length * rec.dt; t += 0.1) {
    const b = bodyAt(rec, t);
    for (const n of feet) floor[n] = Math.min(floor[n]!, b.at.get(n)!.y);
  }

  const seconds = take.beats.at(-1)![1];
  const count = Math.round(seconds * fps) + 1;
  const bodies = Array.from({ length: count }, (_, i) => see(warp(take.beats, i / fps)));
  const turns = bodies.map((b) => {
    const world: Record<string, Quaternion> = {};
    for (const [bone, [src, q]] of Object.entries(fix)) world[bone] = heading.clone().multiply(b.turn.get(src)!).multiply(q);
    return localTurns(world);
  });

  // Exaggerate: every joint moves further from its own average of the moment.
  const boost = take.boost ?? 1;
  const reach = Math.round(fps * 0.22);
  const grown = turns.map((q, i) => Object.fromEntries(BONES.map((b) => {
    if (boost === 1 || b === 'hips' || /^(foot|hand|neck)/.test(b)) return [b, q[b]!];
    const mean = soften(turns.map((x) => x[b]!), i, reach);
    const away = mean.clone().invert().multiply(q[b]!);
    if (away.w < 0) away.set(-away.x, -away.y, -away.z, -away.w);
    const angle = 2 * Math.acos(Math.min(1, away.w));
    if (angle < 1e-4) return [b, q[b]!];
    const axis = new Vector3(away.x, away.y, away.z).normalize();
    return [b, mean.multiply(new Quaternion().setFromAxisAngle(axis, angle * boost))];
  })));

  const start = bodies[0]!.at.get('Hips')!;
  const end = bodies.at(-1)!.at.get('Hips')!;
  const poses = grown.map((q, i) => {
    const b = bodies[i]!;
    const k = i / (count - 1);
    const p = b.at.get('Hips')!.clone().sub(start).sub(end.clone().sub(start).multiplyScalar(k)).applyQuaternion(heading).multiplyScalar(scale * (take.travel ?? 1));
    if (spread) {
      // Wide sleeves need room beside the body.
      for (const [s, side] of SIDES) {
        const dir = armDir(side).applyQuaternion(q[`upperArm${s}`]!);
        q[`upperArm${s}`]!.premultiply(new Quaternion().setFromAxisAngle(AXIS.Z, spread * 0.8 * D * side * Math.max(0, -dir.y) ** 2));
      }
    }
    const air = Math.max(0, Math.min(...feet.map((n) => b.at.get(take.mirror ? SWAP(n) : n)!.y - floor[n]!)) * scale - 0.035);
    const standing = legs.thigh + legs.shin + legs.sole;
    p.y = -lowest(worldTurns(q), legs) - standing + air * (take.leap ?? 1);
    return { q, hips: p };
  });
  // Ground contact is computed frame by frame; take the jitter out of it.
  const y = poses.map((p) => p.hips.y);
  poses.forEach((p, i) => {
    let [sum, w] = [0, 0];
    for (let j = Math.max(0, i - 2); j <= Math.min(count - 1, i + 2); j++) {
      const g = Math.exp(-((j - i) ** 2) / 2);
      sum += y[j]! * g;
      w += g;
    }
    p.hips.y = sum / w;
  });
  return poses;
}
