import { describe, expect, it } from 'vitest';
import {
  CHUNK, GATE, Kind, LAKE, PAGODA, PLACES, PROP_STRIDE, WATER_Y, biomeAt, chunkProps, dominantBiome, heightAt,
  arrival, geo, newBiome, slopeAt,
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
    expect(dominantBiome(0, -900)).toBe('mountain');
    expect(dominantBiome(900, 0)).toBe('bamboo');
    expect(dominantBiome(0, 800)).toBe('lake');
    expect(heightAt(LAKE.x, LAKE.z)).toBeLessThan(WATER_Y - 5);
  });

  it('has continuous heights and biome weights that never exceed one', () => {
    const b = newBiome();
    for (let i = 0; i < 6000; i++) {
      const x = Math.cos(i * 2.4) * i * 0.54;
      const z = Math.sin(i * 2.4) * i * 0.54;
      expect(Math.abs(heightAt(x + 0.01, z) - heightAt(x, z))).toBeLessThan(0.2);
      biomeAt(x, z, b);
      expect(Object.values(b).reduce((a: number, v: number) => a + v, 0)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
});

describe('Asia', () => {
  it('has every kind of country, and each can be travelled to', () => {
    for (const name of ['mountain', 'tundra', 'snow', 'desert', 'savanna', 'demon', 'jungle', 'plains'] as const) {
      const [x, z] = arrival(name);
      expect(dominantBiome(x, z), name).toBe(name);
      expect(heightAt(x, z), name).toBeGreaterThan(WATER_Y + 0.5);
      expect(slopeAt(x, z), name).toBeLessThan(0.45);
    }
  });

  it('is shaped like Asia, with its seas and oceans', () => {
    const wet = (lon: number, lat: number) => heightAt(...geo(lon, lat)) < WATER_Y;
    for (const [name, lon, lat] of [['Pacific', 160, 30], ['Indian Ocean', 78, -5], ['Arctic', 150, 77], ['Black Sea', 34, 43], ['Caspian', 50.5, 41.5], ['Red Sea', 37, 21.5], ['Persian Gulf', 51, 27.3], ['Bay of Bengal', 89, 14],
      ['Java Sea', 110, -5], ['Sea of Japan', 135, 40], ['North Natuna Sea', 113, 13], ['Europe', 35, 54], ['Africa', 28, 25], ['Australia', 133, -12.3]] as const) expect(wet(lon, lat), name).toBe(true);
    for (const [name, lon, lat] of [['Ankara', 32.9, 39.9], ['Baghdad', 43, 32.5], ['Riyadh', 46, 25], ['Tehran', 52, 35], ['Delhi', 77, 27.5], ['Siberia', 70, 63], ['Beijing', 116, 40.5], ['Seoul', 127.3, 37], ['Tokyo', 139, 36.3],
      ['Bangkok', 101, 14.5], ['Jakarta', 107.5, -7], ['Java', 110.5, -7.3], ['Sumatra', 102, -2], ['Borneo', 114, 1.6], ['Papua', 139, -5], ['Luzon', 121, 16.5]] as const) expect(wet(lon, lat), name).toBe(false);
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
