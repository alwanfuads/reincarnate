import { WATER_Y, WORLD_RADIUS, WORLD_SEED } from './constants';
import { lerp, smoothstep } from './math';
import { fbm, noise, ridged } from './noise';

export type BiomeName = 'valley' | 'snow' | 'bamboo' | 'lake' | 'desert';

/** Blend weights in [0, 1]; whatever is left over is the central valley. */
export interface Biome {
  snow: number;
  bamboo: number;
  lake: number;
  desert: number;
}

export const LAKE = { x: 0, z: 720, radius: 260 } as const;

const S = WORLD_SEED;
const scratch: Biome = { snow: 0, bamboo: 0, lake: 0, desert: 0 };

/** Snow north (-Z), bamboo east (+X), lake south (+Z), desert west (-X). */
export function biomeAt(x: number, z: number, out: Biome): Biome {
  const r = Math.hypot(x, z);
  const t = smoothstep(300, 560, r);
  if (t === 0) {
    out.snow = out.bamboo = out.lake = out.desert = 0;
    return out;
  }
  const wx = x + noise(x / 210, z / 210, S + 40) * 110;
  const wz = z + noise(x / 210, z / 210, S + 41) * 110;
  const inv = 1 / Math.hypot(wx, wz);
  // The ranges start at cos(45°), so two neighbours never overlap.
  const w = (d: number) => t * smoothstep(0.71, 0.86, d * inv);
  out.snow = w(-wz);
  out.lake = w(wz);
  out.bamboo = w(wx);
  out.desert = w(-wx);
  return out;
}

export function dominantBiome(x: number, z: number): BiomeName {
  const b = biomeAt(x, z, scratch);
  if (b.snow > 0.5) return 'snow';
  if (b.bamboo > 0.5) return 'bamboo';
  if (b.lake > 0.5) return 'lake';
  if (b.desert > 0.5) return 'desert';
  return 'valley';
}

const riverX = (z: number): number => 58 + 34 * Math.sin(z * 0.009) + 13 * Math.sin(z * 0.023 + 1);

/** Approximate distance to the centre line of the river that feeds the lake. */
export function riverDistance(x: number, z: number): number {
  const over = z < -330 ? -330 - z : z > 620 ? z - 620 : 0;
  return Math.hypot(x - riverX(z), over);
}

/** Distance to the centre of the footpath through the sect gate. */
export function pathDistance(x: number, z: number): number {
  const over = z < -260 ? -260 - z : z > 60 ? z - 60 : 0;
  return Math.hypot(x - Math.sin(z * 0.03) * 5 * smoothstep(35, 80, Math.abs(z)), over);
}

/** Terrain height. Pure function of position: no chunk or load order involved. */
export function heightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const b = biomeAt(x, z, scratch);
  const { snow, bamboo, lake, desert } = b;

  let h = 6 + fbm(x / 230, z / 230, 4, S) * 22 + fbm(x / 46, z / 46, 2, S + 7) * 2.2;
  h = lerp(3.2 + noise(x / 30, z / 30, S + 9) * 0.35, h, smoothstep(30, 150, r));
  if (bamboo > 0) h += bamboo * 7;
  if (desert > 0) {
    const crest = 1 - Math.abs(noise(x / 85 + noise(x / 60, z / 60, S + 20) * 0.5, z / 190, S + 21));
    h = lerp(h, 7 + fbm(x / 320, z / 320, 2, S + 22) * 14 + crest * crest * 11, desert);
  }
  if (snow > 0) h += snow * (18 + ridged(x / 460, z / 460, 5, S + 30) ** 1.4 * 330);
  if (lake > 0 || (z > 300 && r < 1100)) {
    const d = Math.hypot(x - LAKE.x, z - LAKE.z) + noise(x / 70, z / 70, S + 50) * 34;
    h = lerp(-17, h, smoothstep(LAKE.radius * 0.62, LAKE.radius * 1.3, d));
  }

  const river = riverDistance(x, z);
  if (river < 95) {
    h = lerp(lerp(h, WATER_Y + 2.4, 0.88), h, smoothstep(20, 95, river));
    h = lerp(-7, h, smoothstep(5, 19, river));
  }

  // Border range that closes off the world.
  const rim = smoothstep(WORLD_RADIUS - 190, WORLD_RADIUS + 130, r);
  if (rim > 0) h += rim * (70 + ridged(x / 300, z / 300, 4, S + 60) * 190);
  return h;
}

/** Rise over run, from central differences. */
export function slopeAt(x: number, z: number, e = 1.5): number {
  return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
}
