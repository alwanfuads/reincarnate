import { WORLD_RADIUS, WORLD_SEED } from './constants';
import { createRng } from './math';

/** Gentle rolling test valley. Phase 2 replaces this with chunked noise. */
export function heightAt(x: number, z: number): number {
  const hills =
    Math.sin(x * 0.031 + 1.3) * Math.cos(z * 0.027) * 2.6 +
    Math.sin(x * 0.071 - z * 0.053) * 0.9 +
    Math.cos(z * 0.113 + x * 0.019) * 0.35;
  // Flatten the spawn area, then raise a low rim towards the edge of the valley.
  const r = Math.hypot(x, z);
  const spawn = Math.min(1, Math.max(0, (r - 8) / 30));
  const rim = Math.min(1, Math.max(0, (r - WORLD_RADIUS * 0.8) / 45));
  return hills * spawn * spawn * (3 - 2 * spawn) + rim * rim * (3 - 2 * rim) * 6;
}

/** Vertical-cylinder obstacle; `height` is measured from the ground. */
export interface Obstacle {
  x: number;
  z: number;
  radius: number;
  height: number;
}

export function createObstacles(count = 70, seed = WORLD_SEED): Obstacle[] {
  const rng = createRng(seed);
  const out: Obstacle[] = [];
  for (let i = 0; i < count; i++) {
    const angle = rng() * Math.PI * 2;
    const dist = 14 + Math.sqrt(rng()) * (WORLD_RADIUS * 0.8 - 14);
    const radius = 0.7 + rng() * rng() * 2.6;
    out.push({
      x: Math.cos(angle) * dist,
      z: Math.sin(angle) * dist,
      radius,
      height: radius * (1.1 + rng() * 1.2),
    });
  }
  return out;
}
