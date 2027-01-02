import { describe, expect, it } from 'vitest';
import { WATER_Y, courses, heightAt, isHigh, reliefAt, waterBend, waterNear, inWorld, POOLS } from '../src/index';

describe('the lie of the land', () => {
  const { water, lava } = courses();
  it('lets every stream run downhill only, and widen on its way', () => {
    expect(water.length).toBeGreaterThan(150);
    expect(lava.length).toBeGreaterThan(8);
    for (const line of [...water, ...lava]) {
      for (let i = 1; i < line.length; i++) expect(line[i]![2]).toBeLessThanOrEqual(line[i - 1]![2] + 0.11);
      // The arms of a delta share what one river brought; brooks only grow.
      if (isHigh(line[0]![2])) expect(line.at(-1)![3]).toBeGreaterThanOrEqual(line[0]![3] - 0.11);
    }
  });
  it('brings every brook to a larger water', () => {
    const lost = water.filter((line) => {
      const [x, z, y] = line.at(-1)!;
      if (y < 1 || !inWorld(x, z, 60)) return false;
      if (POOLS.some((p) => Math.hypot(p[0] - x, p[1] - z) < p[2] * 1.6 + 12)) return false;
      return !water.some((o) => o !== line && o.some((p) => Math.hypot(p[0] - x, p[1] - z) < 14));
    });
    expect(lost.map((l) => l.at(-1))).toEqual([]);
  });
  it('keeps the water in its bed', () => {
    let [n, dry] = [0, 0];
    for (const line of water) for (const [px, pz, y] of line) {
      const [x, z] = waterBend(px, pz);
      if (!isHigh(y) || waterNear(x, z, 8).edge > -0.3) continue;
      n++;
      if (heightAt(x, z) > waterNear(x, z, 8).level) dry++;
    }
    expect(n).toBeGreaterThan(800);
    expect(dry / n).toBeLessThan(0.03);
  });
  it('has no steps between its squares, and mountains that hang together', () => {
    for (let i = 0; i < 400; i++) {
      const [x, z] = [-3400 + i * 16, -2200 + ((i * 373) % 3000)];
      expect(Math.abs(reliefAt(x - 0.01, z).y - reliefAt(x + 0.01, z).y)).toBeLessThan(0.1);
    }
    // A peak stands on a range: the land around it is high as well.
    let lonely = 0;
    let peaks = 0;
    for (let z = -2700; z < 900; z += 48) for (let x = -3400; x < 2600; x += 48) {
      if (reliefAt(x, z).y < 120) continue;
      peaks++;
      let around = 0;
      for (let k = 0; k < 12; k++) if (reliefAt(x + Math.cos(k * 0.524) * 100, z + Math.sin(k * 0.524) * 100).y > 65) around++;
      if (around < 3) lonely++;
    }
    expect(peaks).toBeGreaterThan(100);
    expect(lonely / peaks).toBeLessThan(0.03);
  });
  it('lies under the sea where the sea is', () => expect(heightAt(-1000, 1900)).toBeLessThan(WATER_Y));
});
