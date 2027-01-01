import type { MoveId } from '@reincarnate/shared';
import { Vector3, type Camera, type Object3D } from 'three';

/** Where somebody was touched, and how they answer: a gesture and a kind of line. */
export type Zone = 'head' | 'hand' | 'body';
const SPOTS: readonly (readonly [bone: string, zone: Zone, reach: number])[] = [
  ['head', 'head', 0.2], ['handL', 'hand', 0.13], ['handR', 'hand', 0.13], ['chest', 'body', 0.26], ['hips', 'body', 0.26], ['shinL', 'body', 0.2], ['shinR', 'body', 0.2], ['footL', 'body', 0.18], ['footR', 'body', 0.18],
];
const p = new Vector3();
const q = new Vector3();

/** Finds the part of the body under a point of the screen (-1..1), or null. */
export function touched(root: Object3D, cam: Camera, x: number, y: number, aspect: number): Zone | null {
  let best: Zone | null = null;
  let low = 1;
  const right = new Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
  for (const [bone, zone, reach] of SPOTS) {
    const b = root.getObjectByName(bone);
    if (!b) continue;
    b.getWorldPosition(p);
    // The head turns about its lower end.
    if (zone === 'head') p.y += 0.1;
    q.copy(p).addScaledVector(right, reach).project(cam);
    p.project(cam);
    const size = Math.hypot((q.x - p.x) * aspect, q.y - p.y);
    const d = Math.hypot((x - p.x) * aspect, y - p.y) / size;
    if (d < low) [low, best] = [d, zone];
  }
  return best;
}

/** Answers a touch. Poking again and again earns a scolding. */
export class Manners {
  private times: number[] = [];
  answer(zone: Zone, now: number): { move: MoveId; say: string } {
    this.times = [...this.times.filter((t) => now - t < 6000), now];
    if (zone === 'body' && this.times.length >= 4) {
      this.times = [];
      return { move: 'proud', say: 'tease' };
    }
    return zone === 'head' ? { move: 'happy', say: 'pat' } : zone === 'hand' ? { move: this.times.length % 2 ? 'giggle' : 'cheer', say: 'hand' } : { move: 'startled', say: 'touch' };
  }
}
