import { CHUNK, WATER_Y, WORLD_RADIUS, WORLD_SEED, WORLD_SIZE } from './constants';
import { createRng } from './math';
import type { Obstacle } from './movement';
import { hash2, noise } from './noise';
import { biomeAt, heightAt, pathDistance, riverDistance, slopeAt, type Biome } from './terrain';

export const Kind = { peach: 0, broadleaf: 1, pine: 2, bamboo: 3, rock: 4, tower: 5, isle: 6 } as const;

/** Packed prop: x, y, z, scale, rotation, tint, kind, vertical scale. */
export const PROP_STRIDE = 8;

export interface Landmark {
  x: number;
  z: number;
}
export const GATE: Landmark = { x: 0, z: -34 };
export const PAGODA: Landmark = { x: -44, z: -66 };

/** Floating islands: scenery until flight exists. */
export const ISLES: readonly { x: number; y: number; z: number; radius: number }[] = [
  { x: 95, y: 88, z: 610, radius: 40 },
  { x: -170, y: 118, z: 800, radius: 56 },
  { x: 210, y: 96, z: -250, radius: 34 },
  { x: 275, y: 122, z: -190, radius: 22 },
  { x: -250, y: 105, z: -230, radius: 44 },
  { x: -330, y: 135, z: 260, radius: 30 },
  { x: 390, y: 140, z: 330, radius: 50 },
];

const biome: Biome = { snow: 0, bamboo: 0, lake: 0, desert: 0 };
let towerCache: Float32Array | undefined;

/** All limestone towers. They are visible from afar, so they are not chunked. */
export function towers(): Float32Array {
  if (towerCache) return towerCache;
  const cell = 128;
  const n = WORLD_SIZE / cell;
  const out: number[] = [];
  for (let i = 0; i < n * n; i++) {
    const cx = (i % n) - n / 2;
    const cz = Math.floor(i / n) - n / 2;
    const rng = createRng(Math.floor(hash2(cx, cz, WORLD_SEED + 90) * 2 ** 32));
    const x = (cx + 0.15 + rng() * 0.7) * cell;
    const z = (cz + 0.15 + rng() * 0.7) * cell;
    const r = Math.hypot(x, z);
    const b = biomeAt(x, z, biome);
    const radius = 11 + rng() * 15;
    // Towers gather in groups, leaving open plains between them.
    const group = noise(x / 330, z / 330, WORLD_SEED + 91);
    const chance = b.desert > 0.4 ? 0.25 : 0.42 + group * 0.75 + b.lake * 0.1;
    const height = (b.desert > 0.4 ? 22 : 48) + rng() * rng() * 110;
    const spin = rng() * Math.PI * 2;
    if (rng() > chance || r < 175 || r > WORLD_RADIUS - 60 || b.snow > 0.25) continue;
    if (riverDistance(x, z) < radius + 16) continue;
    out.push(x, Math.min(heightAt(x, z), heightAt(x + radius, z), heightAt(x - radius, z)) - 4, z,
      radius, spin, b.desert, Kind.tower, height);
  }
  return (towerCache = new Float32Array(out));
}

/** Trees and rocks of one chunk. Deterministic, so nothing needs to be sent or stored. */
export function chunkProps(cx: number, cz: number): Float32Array {
  const rng = createRng(Math.floor(hash2(cx, cz, WORLD_SEED + 80) * 2 ** 32));
  const x0 = cx * CHUNK;
  const z0 = cz * CHUNK;
  if (Math.hypot(x0 + CHUNK / 2, z0 + CHUNK / 2) > WORLD_RADIUS + 150) return new Float32Array(0);
  const blockers = towersTouching(x0, z0);
  const out: number[] = [];
  const grid = 10;
  const cell = CHUNK / grid;
  for (let i = 0; i < grid * grid; i++) {
    // Draw every random number up front so one rejection never shifts the rest.
    const x = x0 + ((i % grid) + rng()) * cell;
    const z = z0 + (Math.floor(i / grid) + rng()) * cell;
    const pick = rng();
    const chance = rng();
    const size = rng();
    const rot = rng() * Math.PI * 2;
    const tint = rng();

    const b = biomeAt(x, z, biome);
    const forest = noise(x / 95, z / 95, WORLD_SEED + 81);
    const r = Math.hypot(x, z);
    let kind = -1;
    let scale = 1;
    if (pick < b.snow) {
      if (chance < 0.2 + forest * 0.3) kind = Kind.pine;
      else if (chance > 0.97) kind = Kind.rock;
    } else if (pick < b.snow + b.desert) {
      if (chance < 0.025) kind = Kind.rock;
    } else if (pick < b.snow + b.desert + b.bamboo) {
      if (chance < 0.62 + forest * 0.4) kind = Kind.bamboo;
      else if (chance > 0.98) kind = Kind.rock;
    } else if (chance > 0.982) {
      kind = Kind.rock;
    } else if (r < 170) {
      if (chance < 0.07) kind = Kind.peach;
    } else if (forest > 0.08) {
      if (chance < 0.12 + forest * 0.5) kind = tint < 0.3 ? Kind.pine : Kind.broadleaf;
    } else if (chance < 0.035) {
      kind = tint < 0.55 ? Kind.peach : Kind.broadleaf;
    }
    if (kind < 0) continue;
    if (kind === Kind.rock) scale = 0.5 + size * size * 2.4;
    else scale = 0.75 + size * 0.6;

    if (r < 16 || pathDistance(x, z) < 3.2 + scale) continue;
    if (Math.hypot(x - GATE.x, z - GATE.z) < 13 || Math.hypot(x - PAGODA.x, z - PAGODA.z) < 15) continue;
    if (blockers.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius + 1.5)) continue;
    const y = heightAt(x, z);
    if (kind !== Kind.rock && (y < WATER_Y + 0.9 || y > 125 || slopeAt(x, z) > 0.85)) continue;
    out.push(x, y - 0.08, z, scale, rot, tint, kind, kind === Kind.rock ? scale * (0.7 + tint * 0.5) : scale);
  }
  return new Float32Array(out);
}

/** Collision cylinder of a packed prop. */
export function propObstacle(p: Float32Array, i: number): Obstacle {
  const scale = p[i + 3]!;
  const kind = p[i + 6]!;
  const o: Obstacle = { x: p[i]!, y: p[i + 1]!, z: p[i + 2]!, radius: 0, height: p[i + 7]! };
  if (kind === Kind.tower) o.radius = scale * 0.86;
  else if (kind === Kind.rock) o.radius = scale * 0.92;
  else {
    o.radius = (kind === Kind.bamboo ? 0.22 : 0.28) * scale;
    o.height = 7 * scale;
  }
  return o;
}

export function towersTouching(x0: number, z0: number): Obstacle[] {
  const all = towers();
  const out: Obstacle[] = [];
  for (let i = 0; i < all.length; i += PROP_STRIDE) {
    const reach = all[i + 3]! + CHUNK;
    if (Math.abs(all[i]! - x0 - CHUNK / 2) < reach && Math.abs(all[i + 2]! - z0 - CHUNK / 2) < reach) {
      out.push(propObstacle(all, i));
    }
  }
  return out;
}
