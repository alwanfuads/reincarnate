import { describe, expect, it } from 'vitest';
import {
  CHUNK, GATE, Kind, LAKE, PAGODA, PLACES, PROP_STRIDE, WATER_Y, biomeAt, chunkProps, dominantBiome, heightAt,
  slopeAt,
} from '../src/index';

const each = (p: Float32Array, f: (i: number) => void) => {
  for (let i = 0; i < p.length; i += PROP_STRIDE) f(i);
};

describe('terrain', () => {
  it('is dry and gentle where people arrive, at the gate and the pagoda', () => {
    const at = (['valley', 'sakura', 'river'] as const).map((n) => ({ x: PLACES[n][0], z: PLACES[n][1] }));
    for (const { x, z } of [...at, GATE, PAGODA]) {
      expect(heightAt(x, z)).toBeGreaterThan(WATER_Y + 0.5);
      expect(slopeAt(x, z)).toBeLessThan(0.3);
    }
  });

  it('puts each biome in its direction', () => {
    expect(dominantBiome(0, 0)).toBe('valley');
    expect(dominantBiome(0, -900)).toBe('snow');
    expect(dominantBiome(900, 0)).toBe('bamboo');
    expect(dominantBiome(-900, 0)).toBe('desert');
    expect(dominantBiome(0, 800)).toBe('lake');
    expect(heightAt(LAKE.x, LAKE.z)).toBeLessThan(WATER_Y - 5);
  });

  it('has continuous heights and biome weights that never exceed one', () => {
    const b = { snow: 0, bamboo: 0, lake: 0, desert: 0 };
    for (let i = 0; i < 4000; i++) {
      const x = Math.cos(i * 2.4) * i * 0.4;
      const z = Math.sin(i * 2.4) * i * 0.4;
      expect(Math.abs(heightAt(x + 0.01, z) - heightAt(x, z))).toBeLessThan(0.2);
      biomeAt(x, z, b);
      expect(b.snow + b.bamboo + b.lake + b.desert).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
});

describe('props', () => {
  it('are the same regardless of generation order', () => {
    const a = chunkProps(5, 3);
    chunkProps(-7, 2);
    expect(chunkProps(5, 3)).toEqual(a);
    expect(a.length).toBeGreaterThan(0);
  });

  it('stay inside their chunk, out of the water and off the spawn', () => {
    for (let cx = -14; cx < 14; cx += 1) {
      for (let cz = -14; cz < 14; cz += 1) {
        const p = chunkProps(cx, cz);
        each(p, (i) => {
          expect(Math.floor(p[i]! / CHUNK)).toBe(cx);
          expect(Math.floor(p[i + 2]! / CHUNK)).toBe(cz);
          expect(Math.hypot(p[i]! - PLACES.valley[0], p[i + 2]! - PLACES.valley[1])).toBeGreaterThan(p[i + 3]! + 1.5);
          if (p[i + 6] !== Kind.rock) expect(p[i + 1]).toBeGreaterThan(WATER_Y);
        });
      }
    }
  });

  it('grows bamboo in the east and pines in the north', () => {
    const count = (cx: number, cz: number, kind: number) => {
      let n = 0;
      for (let i = 0; i < 16; i++) {
        const p = chunkProps(cx + (i % 4), cz + (i >> 2));
        each(p, (k) => p[k + 6] === kind && n++);
      }
      return n;
    };
    expect(count(13, -2, Kind.bamboo)).toBeGreaterThan(150);
    expect(count(-2, -12, Kind.pine)).toBeGreaterThan(20);
  });
});
