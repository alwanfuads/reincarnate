import { CHUNK, WATER_Y, inWorld, WORLD_SEED, WORLD } from './constants';
import { createRng, lerp, smoothstep } from './math';
import { hash2, noise } from './noise';
import { SPIRES, valleyPlant, valleySet, valleyWeight, type ValleyPlant } from './river-valley';
import { SAKURA, gardenPlant, gardenSet, sakuraWeight, type GardenPlant } from './sanctuary';
import {
  BLUFF, CREEK, FALL_LANES, GATE, MESAS, OUTLET, PAGODA, PAVILION, POND, SPRING, TEAHOUSE, biomeAt, creekDistance, heightAt, outletDistance, pathDistance, pondShore, riverDistance, slopeAt, newBiome,
} from './terrain';
import { cragTop } from './crag';
import { BLOOD, BOREAL, builtUp, mereShore } from './realms';
import { relicIn } from './relics';
import { ruinsNear } from './ruins';
import { REEF, brookAt, cragAt, lavaAt, oasisDistance, rangeAt, shoreAt, snowLine, streamAt, gorgeLine, riftAt } from './lands';

/** Prop kinds; everything before `rock` is a plant. `cloud` is a pine with layered pads, `dead` a charred trunk. */
export const Kind = {
  peach: 0, broadleaf: 1, pine: 2, bamboo: 3, cloud: 4, sakura: 5, weeping: 6, palm: 7, acacia: 8, dead: 9, rock: 10, tower: 11, isle: 12,
  /** A crystal cluster or a splinter of rock: tint 2 is black glass, 3 is ice. */
  shard: 13,
  /** A block of Eternal Ice, then the bones of beasts (tint 4 in ash, 5 in ice), and a mine for black glass. */
  block: 14, beast: 15, skull: 16, mammoth: 17, mine: 18,
  /** An inscribed stone; its tint is 4 in ash, 5 in ice, 0 anywhere else. */
  stele: 19,
  /** What the first cultivators left (see `ruins.ts`), and a tree the storm threw. Tint is the tone of their stone. */
  column: 20, fallen: 21, wall: 22, guardian: 23, shrine: 24, dais: 25, log: 26, ring: 27, sage: 28, warlord: 29, spire: 30,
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
  { x: 190, y: 88, z: 560, radius: 40 },
  { x: -190, y: 135, z: 430, radius: 52 },
  { x: -330, y: 135, z: 260, radius: 30 },
  { x: 390, y: 140, z: 330, radius: 50 },
];

const biome = newBiome();
let towerCache: Float32Array | undefined;

/** All limestone towers. They are visible from afar, so they are not chunked. */
export function towers(): Float32Array {
  if (towerCache) return towerCache;
  const cell = 128;
  const [x0, z0] = [Math.floor(WORLD.west / cell) - 3, Math.floor(WORLD.north / cell) - 3];
  const [n, m] = [Math.ceil(WORLD.east / cell) + 3 - x0, Math.ceil(WORLD.south / cell) + 3 - z0];
  const out: number[] = [];
  for (let i = 0; i < n * m; i++) {
    const cx = (i % n) + x0;
    const cz = Math.floor(i / n) + z0;
    const rng = createRng(Math.floor(hash2(cx, cz, WORLD_SEED + 90) * 2 ** 32));
    const x = (cx + 0.15 + rng() * 0.7) * cell;
    const z = (cz + 0.15 + rng() * 0.7) * cell;

    const r = Math.hypot(x, z);
    const b = biomeAt(x, z, biome);
    const radius = 11 + rng() * 15;
    const { inland } = shoreAt(x, z);
    // Karst stands in the warm seas too.
    const isle = b.jungle > 0.5;
    if (inland < (isle ? -30 : 25) || streamAt(x, z) < radius + 8 || rangeAt(x, z) > 25) continue;
    // Towers gather in groups, leaving open plains between them.
    const group = noise(x / 330, z / 330, WORLD_SEED + 91);
    // Karst belongs to the south of China and the lands behind it; elsewhere a lone rock stands out at most.
    const south = z > -60 && x > -560 ? 1 : 0.12;
    const chance = b.desert > 0.4 ? 0.08 : b.savanna > 0.4 ? 0.07 * south : isle ? 0.3 : (0.42 + group * 0.75) * (r < 620 ? 1 : south);
    const bare = b.desert > 0.4 || b.savanna > 0.4;
    const height = (bare ? 22 : 48) + rng() * rng() * 110;
    const spin = rng() * Math.PI * 2;
    // Nothing stands between the arrival point and the great cliffs.
    if (z < -120 && Math.abs(x) < -z * 1.15 && r < 560) continue;
    if (rng() > chance || r < 175 || b.taiga + b.alpine + b.steppe > 0.4 || b.ice > 0.1) continue;
    // Its own mountains stand there.
    if (b.demon > 0) continue;
    if (b.desert + b.savanna > 0 && oasisDistance(x, z) < 95) continue;
    if (riverDistance(x, z) < radius + 16 || Math.hypot(x - SAKURA.x, z - SAKURA.z) < SAKURA.radius + 30 || valleyWeight(SAKURA.x - x, SAKURA.z - z) > 0.1) continue;
    if (MESAS.some(([mx, mz, mr]) => Math.hypot(x - mx, z - mz) < mr * 1.25 + radius)) continue;
    out.push(x, Math.min(groundAt(x, z), groundAt(x + radius, z), groundAt(x - radius, z)) - 4, z,
      isle ? radius * 0.75 : radius, spin, Math.max(b.desert, b.savanna), Kind.tower, height);
  }
  SPIRES.forEach(([lx, lz, radius, height], i) => {
    const [x, z] = [SAKURA.x - lx, SAKURA.z - lz];
    out.push(x, Math.min(groundAt(x, z), groundAt(x + radius, z), groundAt(x - radius, z)) - 3, z, radius, i * 1.7, 0, Kind.tower, height);
  });
  return (towerCache = new Float32Array(out));
}

const onMesa = (x: number, z: number): boolean => MESAS.some(([mx, mz, r]) => Math.hypot(x - mx, z - mz) < r * 1.75);

/** Trees and rocks of one chunk. Deterministic, so nothing needs to be sent or stored. */
export function chunkProps(cx: number, cz: number): Float32Array {
  const rng = createRng(Math.floor(hash2(cx, cz, WORLD_SEED + 80) * 2 ** 32));
  const x0 = cx * CHUNK;
  const z0 = cz * CHUNK;
  // What lies beyond the border is still seen from it.
  if (!inWorld(x0 + CHUNK / 2, z0 + CHUNK / 2, -500)) return new Float32Array(0);
  const blockers = towersTouching(x0, z0);
  const out: number[] = [];
  const ruins = ruinsNear(x0, z0, CHUNK, 24, clearOfTowers);
  for (const ruin of ruins) for (const p of ruin.pieces) {
    if (Math.floor(p.x / CHUNK) === cx && Math.floor(p.z / CHUNK) === cz) out.push(p.x, p.y, p.z, p.size, p.turn, ruin.tone, Kind[p.kind], p.tall);
  }
  const taken = (x: number, z: number, gap: number): boolean => ruins.some((r) => Math.hypot(x - r.x, z - r.z) < r.reach + gap);
  const found = relicIn(cx, cz);
  const relic = found && !taken(found.x, found.z, found.size) ? found : null;
  if (relic && blockers.every((o) => Math.hypot(relic.x - o.x, relic.z - o.z) > o.radius + relic.size * 0.5)) {
    const { kind, x, y, z, size, turn, tone } = relic;
    out.push(x, y, z, size, turn, tone, Kind[kind], size);
    // Around a mine the black glass lies open.
    if (kind === 'mine') for (let i = 0; i < 9; i++) {
      const a = 0.75 + (i / 8) * 4.8;
      const [far, s] = [size * (1.35 + hash2(i, cx, WORLD_SEED + 84) * 0.8), 0.8 + hash2(i, cz, WORLD_SEED + 85) * 0.9];
      const [px, pz] = [x + Math.cos(a - turn) * far, z + Math.sin(a - turn) * far];
      if (Math.floor(px / CHUNK) === cx && Math.floor(pz / CHUNK) === cz && lavaAt(px, pz) === 0 && riftAt(px, pz) === 0 && !builtUp(px, pz)) out.push(px, groundAt(px, pz) - 0.4 * s, pz, s, i * 1.9, 2, Kind.shard, s * (1.9 + hash2(i, cx + cz, WORLD_SEED + 86) * 1.4));
    }
  }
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
    let tint = rng();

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
    if (builtUp(x, z) || (ruins.length && taken(x, z, 0.5))) continue;
    const b = biomeAt(x, z, biome);
    const forest = noise(x / 95, z / 95, WORLD_SEED + 81);
    const r = Math.hypot(x, z);
    let kind = -1;
    let scale = 1;
    let low = false;
    const range = rangeAt(x, z);
    if (b.desert + b.steppe + b.savanna + b.jungle + b.taiga + b.alpine + b.demon + b.ice > 0.3) {
      if (b.demon > 0.3) {
        if (lavaAt(x, z) > 0 || riftAt(x, z) > 0) continue;
        // Splinters stand along the rims, where the ground tore.
        const rim = gorgeLine(x, z);
        const torn = smoothstep(0.24, 0.15, rim) * 0.1 + Math.max(0, noise(x / 60, z / 60, WORLD_SEED + 82) - 0.25) * 0.3 + smoothstep(10, 45, cragAt(x, z)) * 0.07;
        if (b.demon > 0.6 && rim > 0.11 && chance > 1 - torn) kind = Kind.shard;
        // A dead wood stands around the lake of blood.
        else if (chance < 0.05 + Math.max(0, forest) * 0.16 + smoothstep(3.4, 1.4, mereShore(BLOOD, x, z)) * 0.3) kind = Kind.dead;
        else if (chance > 0.985) kind = Kind.rock;
      } else if (b.ice > 0.4) {
        if (b.ice > 0.7 && chance > 0.994 - Math.max(0, noise(x / 55, z / 55, WORLD_SEED + 83) - 0.3) * 0.4) kind = tint < 0.5 ? Kind.block : Kind.shard;
        else {
          // Snowed-in groves below the palace of the ice; elsewhere only a few hardy firs.
          const near = smoothstep(290, 90, Math.hypot(x - BOREAL.x - 60, z - BOREAL.z));
          if (chance < 0.012 + Math.max(0, forest) * 0.05 + near * (0.05 + Math.max(0, forest + 0.25) * 0.3)) kind = near > 0.15 && tint < 0.3 ? Kind.sakura : near > 0.15 && tint < 0.5 ? Kind.bamboo : Kind.pine;
        }
      } else if (b.alpine > 0.3) {
        // Above the trees: stones, and crooked pines where it ends.
        if (chance > 0.975) kind = Kind.rock;
        else if (b.alpine < 0.6 && chance < 0.07) [kind, low] = [Kind.pine, true];
      } else if (range > 45) {
        if (chance < 0.1 + forest * 0.2) kind = Kind.pine;
        else if (chance > 0.97) kind = Kind.rock;
      } else if (b.taiga > 0.3) {
        // Conifers without end, and birches where the light gets in.
        if (chance < 0.34 + forest * 0.34) kind = tint < 0.9 ? Kind.pine : Kind.broadleaf;
        else if (chance > 0.988) kind = Kind.rock;
      } else if (b.steppe > 0.3) {
        // Grass as far as the eye reaches; trees only along the rivers.
        if (chance < (streamAt(x, z) < 26 ? 0.12 : 0.006 + Math.max(0, forest - 0.3) * 0.08)) kind = tint < 0.6 ? Kind.broadleaf : Kind.pine;
        else if (chance > 0.988) kind = Kind.rock;
      } else if (b.desert > 0.3 || b.savanna > 0.3) {
        const wet = oasisDistance(x, z);
        const dry = b.desert > 0.3;
        if (wet < 30 && chance < (dry ? 0.34 : 0.16)) kind = dry ? Kind.palm : Kind.acacia;
        else if (!dry && chance < 0.022 + Math.max(0, forest) * 0.07) kind = Kind.acacia;
        else if (chance > (dry ? 0.985 : 0.988 - Math.max(0, -forest - 0.4) * 0.25)) kind = Kind.rock;
      } else if (Math.hypot(x - REEF.x, z - REEF.z) < 420) {
        if (chance < 0.5) kind = Kind.palm;
      } else if (shoreAt(x, z).inland < 34) {
        if (chance < 0.2 + forest * 0.15) kind = Kind.palm;
        else if (chance > 0.985) kind = Kind.rock;
      } else if (chance < 0.5) kind = tint < 0.45 ? Kind.palm : tint < 0.85 ? Kind.broadleaf : Kind.cloud;
    } else if (range > 18) {
      if (chance < 0.2 + forest * 0.3) kind = Kind.pine;
      else if (chance > 0.97) kind = Kind.rock;
    } else if (pick < b.bamboo) {
      if (chance < 0.62 + forest * 0.4) kind = Kind.bamboo;
      else if (chance > 0.98) kind = Kind.rock;
    } else if (chance > 0.982) {
      kind = Kind.rock;
    } else if (onMesa(x, z)) {
      if (chance < 0.97) kind = tint < 0.3 ? Kind.pine : tint < 0.62 ? Kind.cloud : Kind.broadleaf;
    } else if (r < 190) {
      const edge = smoothstep(44, 84, Math.hypot(x, z + 40));
      if (chance < 0.05 + forest * 0.05 + edge * (0.34 + forest * 0.4)) {
        kind = tint < 0.64 ? Kind.cloud : tint < 0.8 ? Kind.pine : Kind.broadleaf;
      }
    } else if (forest > 0.08) {
      if (chance < 0.12 + forest * 0.5) kind = tint < 0.25 ? Kind.pine : tint < 0.55 ? Kind.cloud : Kind.broadleaf;
    } else if (chance < 0.035) {
      // Peaches and spreading pines grow in the east.
      kind = x < -560 ? Kind.broadleaf : tint < 0.2 ? Kind.peach : tint < 0.7 ? Kind.cloud : Kind.broadleaf;
    }
    if (kind < 0) continue;
    if (kind === Kind.shard) scale = 0.7 + size ** 3 * 2.6;
    else if (kind === Kind.block) scale = 1 + size * size * 1.5;
    else if (kind === Kind.rock) scale = 0.5 + size * size * 2.4;
    else scale = (0.8 + size * size * 0.85) * lerp(0.72, 1, smoothstep(60, 130, r)) * (low ? 0.5 : 1);

    if (Math.hypot(x - 2, z + 7) < 9 || pathDistance(x, z) < 3.2 + scale) continue;
    if (Math.hypot(x - GATE.x, z - GATE.z) < 13 || Math.hypot(x - PAGODA.x, z - PAGODA.z) < 15) continue;
    if (Math.hypot(x - TEAHOUSE.x, z - TEAHOUSE.z) < 12 || inView(x, z)) continue;
    if (blockers.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius + 1.5)) continue;
    if (relic && Math.hypot(x - relic.x, z - relic.z) < relic.size * (relic.kind === 'mine' ? 2.3 : 1.25) + scale) continue;
    const y = groundAt(x, z);
    // Nothing takes root in running water.
    if (kind !== Kind.rock && brookAt(x, z) > y) continue;
    if (kind === Kind.block) {
      if (slopeAt(x, z) < 0.8 && streamAt(x, z) > 3) out.push(x, y - 0.35 * scale, z, scale, rot, 3, kind, scale * (2 + size * 0.8));
      continue;
    }
    if (kind === Kind.shard) {
      if (slopeAt(x, z) > 0.9) continue;
      out.push(x, y - 0.5 * scale, z, scale, rot, b.demon > 0.3 ? 2 : 3, kind, scale * (2.1 + tint * 1.9));
      continue;
    }
    if (kind !== Kind.rock && (y < WATER_Y + 0.9 || (range > 0 && y > snowLine(z) + 4) || slopeAt(x, z) > (onMesa(x, z) ? 1.9 : 0.85))) continue;
    if (kind === Kind.rock && range > 0 && slopeAt(x, z) > 0.9) continue;
    // Snow lies on whatever grows in the ice.
    if (kind !== Kind.rock && b.ice > 0.4) tint += 2;
    // No moss grows on stones where it is dry or icy.
    out.push(x, y - 0.08, z, scale, rot, kind === Kind.rock && b.demon > 0.4 ? 2 : kind === Kind.rock && b.steppe + b.desert + b.alpine + b.demon + b.ice > 0.4 ? 0 : tint, kind, kind === Kind.rock ? scale * (0.7 + tint * 0.5) : scale);
  }
  // Old trees fall, and lie where they fell.
  for (let i = 0; i < 2; i++) {
    const [x, z, roll, turn, size] = [x0 + (0.15 + rng() * 0.7) * CHUNK, z0 + (0.15 + rng() * 0.7) * CHUNK, rng(), rng() * Math.PI * 2, 0.65 + rng() * 0.45];
    if (Math.hypot(x, z) < 130 || roll > 0.34 || builtUp(x, z) || taken(x, z, 5) || sakuraWeight(x, z) > 0 || valleyWeight(SAKURA.x - x, SAKURA.z - z) > 0) continue;
    const b = biomeAt(x, z, biome);
    if (b.desert + b.steppe + b.savanna > 0.3 || (b.ice > 0.4 && Math.hypot(x - BOREAL.x - 60, z - BOREAL.z) > 290)) continue;
    if (b.taiga + b.demon + b.ice < 0.4 && noise(x / 95, z / 95, WORLD_SEED + 81) < 0.05) continue;
    const [dx, dz] = [Math.cos(turn), -Math.sin(turn)];
    const at = (t: number): number => groundAt(x + dx * t * size, z + dz * t * size);
    const [a, m, e] = [at(-3), at(0.5), at(4)];
    if (Math.min(a, m, e) < WATER_Y + 0.6 || Math.abs(a - e) > 0.9 || Math.abs((a + e) / 2 - m) > 0.35 || lavaAt(x, z) > 0 || riftAt(x, z) > 0 || pathDistance(x, z) < 6 || inView(x, z)) continue;
    // Neither trunk nor roots may reach over a road or into a yard.
    if ([-5, -3, 3, 6].some((t) => builtUp(x + dx * t * size, z + dz * t * size) || builtUp(x + dx * t * size - dz * 2, z + dz * t * size + dx * 2) || builtUp(x + dx * t * size + dz * 2, z + dz * t * size - dx * 2))) continue;
    let clear = blockers.every((o) => Math.hypot(x - o.x, z - o.z) > o.radius + 6);
    for (let k = 0; k < out.length && clear; k += PROP_STRIDE) {
      const [qx, qz] = [out[k]! - x, out[k + 2]! - z];
      const t = Math.max(-3.6, Math.min(4.8, (qx * dx + qz * dz) / size)) * size;
      clear = Math.hypot(qx - dx * t, qz - dz * t) > 0.9 + (out[k + 6]! >= Kind.rock ? out[k + 3]! : 0.3);
    }
    if (clear) out.push(x, Math.min(m, (a + e) / 2) - 0.08, z, size, turn, b.demon > 0.4 ? 4 : b.ice > 0.4 ? 5 : 0, Kind.log, size);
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
  let y = groundAt(x, z);
  if (p.kind === 'rock') {
    for (let k = 0; k < 6; k++) y = Math.min(y, groundAt(x + Math.cos(k * 1.05) * p.scale * 0.75, z + Math.sin(k * 1.05) * p.scale * 0.75) + p.scale * 0.2);
  } else if (y < WATER_Y + Math.max(0.4, p.sink + 0.05) || slopeAt(x, z) > (y > 12 && p.kind !== 'bush' ? 1.9 : 0.9)) return;
  else if (p.kind !== 'bush') {
    // Roots need ground on every side of the trunk.
    for (let k = 0; k < 4; k++) if (groundAt(x + [1.5, 0, -1.5, 0][k]!, z + [0, 1.5, 0, -1.5][k]!) < y - 1) return;
  }
  const kind = p.kind === 'bush' ? (p.tint < 0.5 ? Kind.broadleaf : Kind.sakura) : Kind[p.kind];
  // Blossom shades follow the tint; flowering shrubs stay in the deep pinks.
  const tint = p.kind === 'bush' && kind === Kind.sakura ? 0.75 + p.tint * 0.25 : p.tint;
  out.push(x, y - p.sink, z, p.scale, rot, tint, kind, p.tall);
}

/** Keeps the arrival view over the pond towards the cliffs open. */
const inView = (x: number, z: number): boolean =>
  outletDistance(x, z) < 5 || creekDistance(x, z) < 3.5 || pondShore(x, z) < 1.7 || (z < 12 && z > -58 && Math.abs(x - 2) < 9 - z * 0.28);

/** What a plant or stone stands on: the ground, or the rock face in front of it. */
function groundAt(x: number, z: number): number {
  return Math.max(heightAt(x, z), cragTop(x, z));
}

let glenCache: number[][] | undefined;
/** Hand-composed boulders, pines and shrubs around the pond. */
function glen(): number[][] {
  if (glenCache) return glenCache;
  const out: number[][] = [];
  const rng = createRng(WORLD_SEED + 300);
  const put = (kind: number, x: number, z: number, scale: number, tall: number, tint: number, sink = 0.08) => {
    if (Math.hypot(x - PAVILION.x, z - PAVILION.z) < (kind === Kind.rock ? 3.9 : 4.6) + scale * 0.5) return;
    if (Math.hypot(x - 2, z + 7) < 1.7 + scale || (Math.abs(x - 2) < 0.8 + scale && z > -8 && z < 1)) return;
    let y = groundAt(x, z);
    // On a slope a boulder rests on its lower side, half buried in the bank.
    if (kind === Kind.rock) {
      for (let k = 0; k < 8; k++) y = Math.min(y, groundAt(x + Math.cos(k * 0.785) * scale * 0.75, z + Math.sin(k * 0.785) * scale * 0.75) + scale * 0.18);
    }
    out.push([x, y - sink, z, scale, rng() * 6.283, tint, kind, tall]);
  };
  const stone = (x: number, z: number, s: number, moss: number, flat = 1) => put(Kind.rock, x, z, s, s * (0.6 + rng() * 0.4) * flat, moss, s * 0.16);
  // Shore: big rocks fell from the bluff and lie under it, damp and mossy. Away from it they get smaller, drier and paler.
  for (let i = 0; i < 17; i++) {
    const a = (i / 17) * Math.PI * 2 + rng() * 0.14;
    const e = 1.06 + rng() * 0.2;
    const x = POND.x + Math.cos(a) * POND.rx * e;
    const z = POND.z + Math.sin(a) * POND.rz * e;
    const damp = smoothstep(4, -8, x);
    const size = 0.3 + rng() * rng() * lerp(0.4, 1.6, damp);
    for (let k = 0; k < 4; k++) {
      const s = k ? size * (0.16 + rng() * 0.36) : size;
      const t = rng() * 6.283;
      const reach = size * (1 + rng() * 0.9);
      const [px, pz] = [x + (k ? Math.cos(t) * reach : 0), z + (k ? Math.sin(t) * reach : 0)];
      if (pathDistance(px, pz) > 1.2 + s && pondShore(px, pz) > 1 && outletDistance(px, pz) > 1.5 + s) stone(px, pz, s, k > 2 ? rng() * 0.3 : lerp(0.05 + rng() * 0.45, 0.6 + rng() * 0.4, damp));
    }
  }
  // Foreground of the arrival view: cushions of moss on the near bank, loose stones between them.
  for (const [x, z, s, h, moss] of [[-4.4, -7.4, 1.5, 0.85, 1], [-1.6, -9.3, 0.8, 0.72, 1], [0, -10.2, 0.42, 0.45, 1], [0.2, -8.3, 0.5, 0.42, 0.95], [-2.9, -11, 0.7, 0.5, 0.9], [4.3, -8.6, 0.42, 0.3, 0.5],
    [6.6, -9.4, 0.75, 0.62, 0.3], [-6.6, -10.4, 1.6, 1.1, 1], [5.7, -7.9, 0.34, 0.26, 0.2],
    [-2.5, -5.6, 0.75, 0.5, 1], [-3.9, -4.9, 1.1, 0.6, 1], [5.2, -5.6, 0.4, 0.3, 0.9], [-1.4, -6.7, 0.34, 0.3, 0.2]] as const) put(Kind.rock, x, z, s, h, moss, s * 0.14);
  // Boulders at the water's edge, standing half in the pond; smaller ones lean on them.
  for (const [x, z, s, h, moss] of [[-3.8, -41.6, 1.75, 1.35, 0.85], [-5.9, -40.2, 1.15, 0.8, 0.9], [-2, -43, 0.75, 0.5, 0.6], [10, -39, 1.55, 1.25, 0.5], [11.6, -37.3, 0.95, 0.65, 0.35], [8.9, -40.7, 0.6, 0.4, 0.4],
    [-8.4, -33.8, 1.6, 1.2, 1], [12.3, -31.4, 1.25, 0.95, 0.35], [11.9, -33.2, 0.6, 0.45, 0.3], [9.9, -15.4, 1.2, 0.95, 0.45], [8.7, -13.5, 0.7, 0.5, 0.6], [-5.6, -13, 1.45, 1.05, 1]] as const) put(Kind.rock, x, z, s, h, moss, s * 0.12);
  for (let i = 0; i < 12; i++) stone(-5 + rng() * 11, -4.4 - rng() * 7, 0.08 + rng() * rng() * 0.26, rng() * 0.4, 0.8);
  // The sill: boulders wedged across the outlet, and cobbles along the stream below.
  for (let i = 0; i < 64; i++) {
    const t = rng() * rng() * 6 + 0.9;
    const k = Math.floor(t);
    const [a, b] = [OUTLET[k]!, OUTLET[k + 1]!];
    const side = (rng() < 0.5 ? -1 : 1) * (1.3 + rng() * 2.6);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const x = lerp(a[0], b[0], t - k) - ((b[1] - a[1]) / len) * side;
    const z = lerp(a[1], b[1], t - k) + ((b[0] - a[0]) / len) * side;
    const s = 0.18 + rng() * rng() * 0.9;
    if (pathDistance(x, z) > 1 + s && pondShore(x, z) > 1) stone(x, z, s, 0.2 + rng() * 0.6);
  }
  // Blocks that broke off the wall: on its shelf, and at its foot where they split the falling water.
  for (let i = 0; i < 40; i++) {
    const angle = (rng() * 2 - 1) * 1.05;
    const d = i % 2 ? 0.95 + rng() * 0.04 : 1.1 + rng() * 0.09;
    const [x, z] = [BLUFF.x + Math.cos(angle) * BLUFF.rx * d, BLUFF.z + Math.sin(angle) * BLUFF.rz * d];
    const s = (i % 2 ? 0.25 : 0.4) + rng() * rng() * 0.9;
    if (FALL_LANES.some(([lane, half]) => Math.abs(z - lane) < half + s * 0.5)) continue;
    out.push([x, Math.max(groundAt(x, z), WATER_Y - 0.5) - s * 0.25, z, s, rng() * 6.283, 0.75 + rng() * 0.25, Kind.rock, s * (0.6 + rng() * 0.4)]);
  }
  for (let i = 0; i < 80; i++) {
    const t = rng() * (CREEK.length - 1.01);
    const k = Math.floor(t);
    const [a, b] = [CREEK[k]!, CREEK[k + 1]!];
    const s = 0.3 + rng() * rng() * 1.1;
    stone(lerp(a[0], b[0], t - k) + (rng() - 0.5) * 6, lerp(a[1], b[1], t - k) + (rng() < 0.5 ? -1 : 1) * (1.3 + rng() * 2), s, 0.6 + rng() * 0.4);
  }
  for (const [dx, dz, s] of [[-3, -2.5, 2.4], [-1, -4.5, 1.9], [-4.5, 1.2, 2.1], [0.5, 3, 1.3], [-6.5, -3, 2.8]] as const) stone(SPRING.x + dx, SPRING.z + dz, s, 0.85, 1.2);
  // Old pines: [x, z, size]. Two frame the view, the rest stand on dry ground above the flood line.
  for (const [x, z, s] of [[-8.6, -7.6, 0.95], [-16, -12, 0.9], [-19, -28, 0.8], [-15.5, -35, 0.72], [-25, -35, 1], [-27, -13, 1.1], [-34, -20, 1.1], [-12, -47, 0.72], [-6.5, -53, 0.55], [1, -60, 0.6], [8, -56, 0.52],
    [-15, -60, 0.72], [14, -63, 0.68], [4, -71, 0.7], [-8, -70, 0.66], [12.6, -52.5, 0.66], [22, -30, 0.9], [20.5, -55.5, 0.85], [37, -42, 1.1], [36, -54, 1.2], [29, -57, 1], [40, -33, 1.2], [31, -24, 1.2], [26, -12, 1.25], [-44, -28, 1.1],
    [-58, -36, 1.2], [-50, -56, 1.2], [-70, -48, 1.2], [-88, -52, 1.3], [20, 16, 1.2]] as const) {
    if (pathDistance(x, z) > 2 && outletDistance(x, z) > 4.5) put(Kind.cloud, x, z, s, s, rng());
  }
  // Round shrubs on the moist belt behind the stones, thinning out uphill.
  for (let i = 0; i < 150; i++) {
    const a = rng() * 6.283;
    const e = 1.32 + rng() * rng() * 1.9;
    const x = POND.x + Math.cos(a) * POND.rx * e;
    const z = POND.z + Math.sin(a) * POND.rz * e;
    const s = 0.065 + rng() * rng() * 0.13;
    if (z > -12 || pathDistance(x, z) < 2.8 || groundAt(x, z) < WATER_Y + 0.75 || slopeAt(x, z) > 0.9 || Math.hypot(x - TEAHOUSE.x, z - TEAHOUSE.z) < 8) continue;
    put(Kind.broadleaf, x, z, s, s * 0.85, 0.35 + rng() * 0.3, s * 2.9);
  }
  return (glenCache = out);
}

const clearOfTowers = (x: number, z: number, r: number): boolean => towersTouching(Math.floor(x / CHUNK) * CHUNK, Math.floor(z / CHUNK) * CHUNK).every((o) => Math.hypot(x - o.x, z - o.z) > o.radius + r);

/** How far each ruin reaches from its middle at size 1. */
const FOOTING: Readonly<Record<number, number>> = {
  [Kind.column]: 0.6, [Kind.fallen]: 2.2, [Kind.wall]: 2.6, [Kind.guardian]: 1, [Kind.shrine]: 1.7, [Kind.dais]: 6.3, [Kind.log]: 2.2, [Kind.ring]: 3.6, [Kind.sage]: 2.7, [Kind.warlord]: 2.7, [Kind.spire]: 2.7,
};

/** Approximate footprint of a packed prop. */
function propObstacle(p: Float32Array, i: number): Obstacle {
  const scale = p[i + 3]!;
  const kind = p[i + 6]!;
  const o: Obstacle = { x: p[i]!, y: p[i + 1]!, z: p[i + 2]!, radius: 0, height: p[i + 7]! };
  if (kind === Kind.tower) o.radius = scale * 0.86;
  else if (kind > Kind.stele) o.radius = scale * FOOTING[kind]!;
  else if (kind >= Kind.rock) o.radius = scale * (kind === Kind.beast || kind === Kind.mammoth ? 1.05 : kind === Kind.stele ? 0.42 : kind === Kind.block ? 0.6 : 0.92);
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
  if (Math.hypot(x - TEAHOUSE.x, z - TEAHOUSE.z) < 9 || Math.hypot(x - PAVILION.x, z - PAVILION.z) < 4) return false;
  if (!towersTouching(cx * CHUNK, cz * CHUNK).every(free)) return false;
  for (let i = 0; i < 9; i++) {
    const p = chunkProps(cx - 1 + (i % 3), cz - 1 + Math.floor(i / 3));
    for (let k = 0; k < p.length; k += PROP_STRIDE) if (!free(propObstacle(p, k))) return false;
  }
  return true;
}
