import { describe, expect, it } from 'vitest';
import { CHUNK, GATE, GROVE, Kind, LAKE, PAGODA, PLACES, PROP_STRIDE, WATER_Y, biomeAt, chunkProps, dominantBiome, heightAt, arrival, geo, newBiome, slopeAt, frostAt } from '../src/index';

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
    expect(dominantBiome(LAKE.x, LAKE.z)).toBe('lake');
    expect(heightAt(LAKE.x, LAKE.z)).toBeLessThan(WATER_Y - 2);
  });

  it('has continuous heights and biome weights that never exceed one', () => {
    const b = newBiome();
    for (let i = 0; i < 6000; i++) {
      const x = Math.cos(i * 2.4) * i * 0.54;
      const z = Math.sin(i * 2.4) * i * 0.54;
      expect(Math.abs(heightAt(x + 0.01, z) - heightAt(x, z)), `${x}, ${z}`).toBeLessThan(0.35);
      biomeAt(x, z, b);
      expect(Object.values(b).reduce((a: number, v: number) => a + v, 0)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
});

describe('Asia', () => {
  it('has every kind of country, and each can be travelled to', () => {
    for (const name of ['mountain', 'taiga', 'bamboo', 'lake', 'desert', 'savanna', 'jungle', 'plains', 'demon', 'ice'] as const) {
      const [x, z] = arrival(name);
      expect(dominantBiome(x, z), name).toBe(name);
      expect(heightAt(x, z), name).toBeGreaterThan(WATER_Y + 0.5);
      expect(slopeAt(x, z), name).toBeLessThan(0.45);
    }
  });

  it('lets the lands of demons and ice fade slowly, and keeps both off the islands', () => {
    const at = (x: number, z: number) => ({ ...biomeAt(x, z, newBiome()) });
    // Walking out of the demon land one meets barren country, sand and dry grass before anything green.
    const seen: string[] = [];
    let last = at(-2500, -1650);
    for (let x = -2500; x < -1500; x += 4) {
      const b = at(x, -1650);
      for (const k of ['demon', 'desert', 'steppe'] as const) if (b[k] > 0.5 && seen.at(-1) !== k) seen.push(k);
      expect(Math.abs(b.demon - last.demon)).toBeLessThan(0.12);
      last = b;
    }
    // Desert and dry grass take turns out there, but the way never leads back into the demon land.
    expect(seen.slice(0, 3)).toEqual(['demon', 'desert', 'steppe']);
    expect(seen.lastIndexOf('demon')).toBe(0);
    for (const [lon, lat] of [[142.8, 53.5], [142.8, 51], [142.6, 48], [143, 43.3]] as const) {
      const b = at(...geo(lon, lat));
      expect([b.ice, b.demon, frostAt(...geo(lon, lat))]).toEqual([0, 0, 0]);
    }
  });

  it('is shaped like Asia, with its seas and oceans', () => {
    const wet = (lon: number, lat: number) => heightAt(...geo(lon, lat)) < WATER_Y;
    for (const [name, lon, lat] of [['Pacific', 134, 22], ['Indian Ocean', 78, -5], ['Kara Sea', 73, 76], ['Arabian Sea', 62, 16], ['Persian Gulf', 51, 27.3], ['Bay of Bengal', 89, 14], ['Gulf of Thailand', 101.5, 10],
      ['Strait of Malacca', 99.5, 4], ['Strait of Hormuz', 56.5, 26.5], ['Sunda Strait', 105.8, -5.95], ['Makassar Strait', 118.5, -2], ['Taiwan Strait', 119.5, 24.3], ['Bohai', 119.5, 38.7], ['Gulf of Tonkin', 107.7, 19.7],
      ['Java Sea', 110, -5], ['Sea of Japan', 134, 40], ['North Natuna Sea', 113, 13], ['Lake Baikal', 108, 53.4], ['Aral Sea', 60.8, 46.3], ['Tonle Sap', 104, 12.9], ['Toba', 98.85, 2.6], ['Australia', 124, -13.5]] as const) expect(wet(lon, lat), name).toBe(true);
    for (const [name, lon, lat] of [['Tehran', 52, 35], ['Delhi', 76.5, 28], ['Siberia', 70, 63], ['Beijing', 116, 40.5], ['Seoul', 127.9, 37], ['Bangkok', 101, 14.5], ['Jakarta', 107.5, -7], ['Java', 110.5, -7.3], ['Tokyo', 139.3, 36.1], ['Hokkaido', 143, 43.3], ['Papua', 138, -4], ['Timor', 125, -9],
      ['Sumatra', 102, -2], ['Borneo', 114, 1.6], ['Luzon', 121, 16.5], ['Sulawesi', 120, -3]] as const) expect(wet(lon, lat), name).toBe(false);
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
    expect(count(Math.floor(GROVE.x / CHUNK) - 2, Math.floor(GROVE.z / CHUNK) - 2, Kind.bamboo)).toBeGreaterThan(150);
    expect(count(-5, -20, Kind.pine)).toBeGreaterThan(20);
  });
});
