import { CHUNK, WATER_Y } from './constants';
import type { MovementWorld, Obstacle } from './movement';
import { GATE, PAGODA, PROP_STRIDE, chunkProps, propObstacle, towersTouching } from './props';
import { heightAt } from './terrain';

const CACHE_LIMIT = 128;

/** Collision view of the generated world, shared by client prediction and the server. */
export class World implements MovementWorld {
  readonly waterLevel = WATER_Y;
  readonly heightAt = heightAt;
  private readonly chunks = new Map<string, Obstacle[]>();
  private readonly near = new Map<string, Obstacle[]>();
  private lastX = NaN;
  private lastZ = NaN;
  private last: Obstacle[] = [];
  private readonly landmarks: Obstacle[];

  constructor() {
    const g = heightAt(GATE.x, GATE.z);
    const p = heightAt(PAGODA.x, PAGODA.z);
    this.landmarks = [-5.6, -2.9, 2.9, 5.6].map((dx) => ({ x: GATE.x + dx, y: g, z: GATE.z, radius: 0.55, height: 8 }));
    this.landmarks.push({ x: PAGODA.x, y: p, z: PAGODA.z, radius: 6.4, height: 24 });
  }

  /** Obstacles of the 3x3 chunks around the point. */
  obstaclesNear(x: number, z: number): readonly Obstacle[] {
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    if (cx === this.lastX && cz === this.lastZ) return this.last;
    this.lastX = cx;
    this.lastZ = cz;
    return (this.last = cached(this.near, `${cx},${cz}`, () => {
      const list = this.landmarks.concat(towersTouching(cx * CHUNK, cz * CHUNK));
      for (let i = 0; i < 9; i++) {
        const px = cx - 1 + (i % 3);
        const pz = cz - 1 + Math.floor(i / 3);
        list.push(...cached(this.chunks, `${px},${pz}`, () => {
          const props = chunkProps(px, pz);
          const out: Obstacle[] = [];
          for (let k = 0; k < props.length; k += PROP_STRIDE) out.push(propObstacle(props, k));
          return out;
        }));
      }
      return list;
    }));
  }
}

function cached<T>(map: Map<string, T>, key: string, make: () => T): T {
  let v = map.get(key);
  if (v === undefined) {
    v = make();
    // Maps iterate in insertion order, so the first key is the oldest.
    if (map.size >= CACHE_LIMIT) map.delete(map.keys().next().value!);
    map.set(key, v);
  }
  return v;
}
