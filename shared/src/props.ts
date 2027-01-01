import { CHUNK, WATER_Y, WORLD_RADIUS, WORLD_SEED, WORLD_SIZE } from './constants';
import { createRng, smoothstep } from './math';
import { hash2, noise } from './noise';
import { SPIRES, valleyPlant, valleySet, valleyWeight, type ValleyPlant } from './river-valley';
import { SAKURA, gardenPlant, gardenSet, sakuraWeight, type GardenPlant } from './sanctuary';
import {
  GATE, MESAS, PAGODA, POND, TEAHOUSE, biomeAt, heightAt, pathDistance, pondShore, riverDistance, slopeAt, type Biome,
} from './terrain';

/** Prop kinds; everything before `rock` is a plant. `cloud` is a pine with layered pads. */
export const Kind = {
  peach: 0, broadleaf: 1, pine: 2, bamboo: 3, cloud: 4, sakura: 5, weeping: 6, rock: 7, tower: 8, isle: 9,
} as const;

/** Packed prop: x, y, z, scale, rotation, tint, kind, vertical scale. */
export const PROP_STRIDE = 8;

/** Vertical-cylinder footprint standing on `y`. */
export interface Obstacle {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
}

/** Floating islands: scenery until flight exists. */
export const ISLES: readonly { x: number; y: number; z: number; radius: number }[] = [
  { x: 95, y: 88, z: 610, radius: 40 },
  { x: -170, y: 118, z: 800, radius: 56 },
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
    if (riverDistance(x, z) < radius + 16 || Math.hypot(x - SAKURA.x, z - SAKURA.z) < SAKURA.radius + 30 || valleyWeight(SAKURA.x - x, SAKURA.z - z) > 0.1) continue;
    if (MESAS.some(([mx, mz, mr]) => Math.hypot(x - mx, z - mz) < mr * 1.25 + radius)) continue;
    out.push(x, Math.min(heightAt(x, z), heightAt(x + radius, z), heightAt(x - radius, z)) - 4, z,
      radius, spin, b.desert, Kind.tower, height);
  }
  SPIRES.forEach(([lx, lz, radius, height], i) => {
    const [x, z] = [SAKURA.x - lx, SAKURA.z - lz];
    out.push(x, Math.min(heightAt(x, z), heightAt(x + radius, z), heightAt(x - radius, z)) - 3, z, radius, i * 1.7, 0, Kind.tower, height);
  });
  return (towerCache = new Float32Array(out));
}

const onMesa = (x: number, z: number): boolean => MESAS.some(([mx, mz, r]) => Math.hypot(x - mx, z - mz) < r * 1.35);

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

    const own = sakuraWeight(x, z);
    if (own > 0.5) {
      const p = gardenPlant(SAKURA.x - x, SAKURA.z - z, pick, chance, size, tint);
      if (p && blockers.every((o) => Math.hypot(x - o.x, z - o.z) > o.radius + 1.5)) plantGarden(out, p, rot);
      continue;
    }
    if (valleyWeight(SAKURA.x - x, SAKURA.z - z) > 0.5) {
      const p = valleyPlant(SAKURA.x - x, SAKURA.z - z, pick, chance, size, tint);
      if (p && blockers.every((o) => Math.hypot(x - o.x, z - o.z) > o.radius + 1)) plantGarden(out, p, rot);
      continue;
    }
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
    } else if (onMesa(x, z)) {
      if (chance < 0.5 + forest * 0.3) kind = tint < 0.55 ? Kind.pine : tint < 0.8 ? Kind.cloud : Kind.broadleaf;
    } else if (r < 190) {
      const edge = smoothstep(62, 105, Math.hypot(x, z + 40));
      if (chance < 0.06 + forest * 0.05 + edge * (0.16 + forest * 0.25)) {
        kind = tint < 0.62 ? Kind.cloud : tint < 0.66 ? Kind.peach : tint < 0.8 ? Kind.pine : Kind.broadleaf;
      }
    } else if (forest > 0.08) {
      if (chance < 0.12 + forest * 0.5) kind = tint < 0.25 ? Kind.pine : tint < 0.55 ? Kind.cloud : Kind.broadleaf;
    } else if (chance < 0.035) {
      kind = tint < 0.2 ? Kind.peach : tint < 0.7 ? Kind.cloud : Kind.broadleaf;
    }
    if (kind < 0) continue;
    if (kind === Kind.rock) scale = 0.5 + size * size * 2.4;
    else scale = 0.75 + size * 0.6;

    if (r < 16 || pathDistance(x, z) < 3.2 + scale) continue;
    if (Math.hypot(x - GATE.x, z - GATE.z) < 13 || Math.hypot(x - PAGODA.x, z - PAGODA.z) < 15) continue;
    if (Math.hypot(x - TEAHOUSE.x, z - TEAHOUSE.z) < 12 || inView(x, z)) continue;
    if (blockers.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius + 1.5)) continue;
    const y = heightAt(x, z);
    if (kind !== Kind.rock && (y < WATER_Y + 0.9 || y > (b.snow > 0.3 ? 125 : 240) || slopeAt(x, z) > 0.85)) continue;
    out.push(x, y - 0.08, z, scale, rot, tint, kind, kind === Kind.rock ? scale * (0.7 + tint * 0.5) : scale);
  }
  for (const p of glen()) {
    if (Math.floor(p[0]! / CHUNK) === cx && Math.floor(p[2]! / CHUNK) === cz) out.push(...p);
  }
  [...gardenSet(), ...valleySet()].forEach((p, i) => {
    if (Math.floor((SAKURA.x - p.x) / CHUNK) === cx && Math.floor((SAKURA.z - p.z) / CHUNK) === cz) plantGarden(out, p, i * 2.4);
  });
  return new Float32Array(out);
}

/** Packs a sanctuary plant. Bushes are low crowns sunk into the ground. */
function plantGarden(out: number[], p: GardenPlant | ValleyPlant, rot: number): void {
  const x = SAKURA.x - p.x;
  const z = SAKURA.z - p.z;
  let y = heightAt(x, z);
  if (p.kind === 'rock') {
    for (let k = 0; k < 6; k++) y = Math.min(y, heightAt(x + Math.cos(k * 1.05) * p.scale * 0.75, z + Math.sin(k * 1.05) * p.scale * 0.75) + p.scale * 0.2);
  } else if (y < WATER_Y + 0.4 || slopeAt(x, z) > 0.9) return;
  const kind = p.kind === 'bush' ? (p.tint < 0.5 ? Kind.broadleaf : Kind.sakura) : Kind[p.kind];
  // Blossom shades follow the tint; flowering shrubs stay in the deep pinks.
  const tint = p.kind === 'bush' && kind === Kind.sakura ? 0.75 + p.tint * 0.25 : p.tint;
  out.push(x, y - p.sink, z, p.scale, rot, tint, kind, p.tall);
}

/** Keeps the arrival view over the pond towards the cliffs open. */
const inView = (x: number, z: number): boolean => z < 14 && z > -112 && Math.abs(x + 4) < 14 - z * 0.42 && pondShore(x, z) < 2.1;

let glenCache: number[][] | undefined;
/** Hand-composed boulders and pines around the pond. */
function glen(): number[][] {
  if (glenCache) return glenCache;
  const out: number[][] = [];
  const rng = createRng(WORLD_SEED + 300);
  const put = (kind: number, x: number, z: number, scale: number, tall: number, tint: number, sink = 0.08) => {
    if (Math.hypot(x, z) < 15.5) return;
    let y = heightAt(x, z);
    // On a slope a boulder rests on its lower side, half buried in the bank.
    if (kind === Kind.rock) {
      for (let k = 0; k < 8; k++) y = Math.min(y, heightAt(x + Math.cos(k * 0.785) * scale * 0.75, z + Math.sin(k * 0.785) * scale * 0.75) + scale * 0.18);
    }
    out.push([x, y - sink, z, scale, rng() * 6.283, tint, kind, tall]);
  };
  // Shore boulders, larger and mossier on the waterfall side.
  for (let i = 0; i < 92; i++) {
    const a = (i / 92) * Math.PI * 2 + rng() * 0.12;
    const e = 0.86 + rng() * 0.36;
    const x = POND.x + Math.cos(a) * POND.rx * e;
    const z = POND.z + Math.sin(a) * POND.rz * e;
    const size = rng();
    const left = Math.cos(a) < -0.3;
    if (pathDistance(x, z) < 2.6) continue;
    const s = 0.28 + size * size * (left ? 2.1 : 1.35);
    put(Kind.rock, x, z, s, s * (0.55 + rng() * 0.35), left ? 0.45 + rng() * 0.55 : rng() * 0.8, s * 0.12);
  }
  // Flat stones standing in the water.
  for (const [x, z, s, h] of [[3, -31, 2.1, 1.3], [7.5, -29, 1.5, 1.15], [9.6, -33, 1.8, 1.0], [-3, -45, 1.6, 1.5],
    [-1, -47, 1.1, 1.3], [12, -45, 1.0, 1.5], [-12, -27, 1.7, 1.2], [-15, -24, 1.2, 1.0], [15, -26, 1.3, 1.2]] as const) {
    put(Kind.rock, x, z, s, Math.max(h, WATER_Y + 0.35 - heightAt(x, z)) + 0.35, 0.15 + rng() * 0.2);
  }
  // Mossy ledges between the cascades.
  for (let i = 0; i < 34; i++) {
    const z = -72 + rng() * 52;
    const x = -46 + rng() * 15 - Math.abs(z + 46) * 0.1;
    const s = 0.7 + rng() * 2.1;
    put(Kind.rock, x, z, s, s * (0.5 + rng() * 0.4), 0.6 + rng() * 0.4, s * 0.25);
  }
  // Bushes: young broadleaf crowns set low in the ground.
  for (let i = 0; i < 64; i++) {
    const a = rng() * Math.PI * 2;
    const e = 1.25 + rng() * rng() * 1.6;
    const x = POND.x + Math.cos(a) * POND.rx * e;
    const z = POND.z + Math.sin(a) * POND.rz * e;
    const s = 0.16 + rng() * 0.2;
    if (pathDistance(x, z) > 2.4 && Math.hypot(x - TEAHOUSE.x, z - TEAHOUSE.z) > 10) put(Kind.broadleaf, x, z, s, s, rng(), s * 2.7);
  }
  for (const [x, z, s] of [[-17, -1, 1.25], [-31, -6, 1.5], [-47, -22, 1.35], [-52, -62, 1.3], [-44, -78, 1.15], [-27, -76, 1.0], [-13, -84, 0.95],
    [4, -82, 0.9], [16, -78, 1.05], [28, -62, 1.2], [33, -84, 1.2], [58, -46, 1.35], [60, -74, 1.4], [47, -78, 1.1], [30, -5, 1.1],
    [51, -28, 1.3], [-60, -40, 1.25], [-38, -92, 1.2], [-22, 14, 1.2]] as const) {
    if (pathDistance(x, z) > 2.2) put(Kind.cloud, x, z, s, s, rng());
  }
  return (glenCache = out);
}

/** Approximate footprint of a packed prop. */
function propObstacle(p: Float32Array, i: number): Obstacle {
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

function towersTouching(x0: number, z0: number): Obstacle[] {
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

/** True when no plant, rock, tower or landmark stands within `gap` metres. */
export function isClear(x: number, z: number, gap: number): boolean {
  const cx = Math.floor(x / CHUNK);
  const cz = Math.floor(z / CHUNK);
  const free = (o: Obstacle) => Math.hypot(o.x - x, o.z - z) >= o.radius + gap;
  if (Math.hypot(x - GATE.x, z - GATE.z) < 8 || Math.hypot(x - PAGODA.x, z - PAGODA.z) < 9) return false;
  if (Math.hypot(x - TEAHOUSE.x, z - TEAHOUSE.z) < 9) return false;
  if (!towersTouching(cx * CHUNK, cz * CHUNK).every(free)) return false;
  for (let i = 0; i < 9; i++) {
    const p = chunkProps(cx - 1 + (i % 3), cz - 1 + Math.floor(i / 3));
    for (let k = 0; k < p.length; k += PROP_STRIDE) if (!free(propObstacle(p, k))) return false;
  }
  return true;
}
