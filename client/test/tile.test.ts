import { WATER_Y, heightAt } from '@reincarnate/shared';
import { describe, expect, it } from 'vitest';
import { SEG, TILE_VERTS, buildTile, tileIndex } from '../src/world/tile';

const N = SEG + 1;
const y = (t: Float32Array, i: number, j: number) => t[(j * N + i) * 3 + 1]!;

describe('terrain tiles', () => {
  it('meet their neighbours without a gap', () => {
    const a = buildTile(64, 3, -5).position;
    const right = buildTile(64, 4, -5).position;
    const below = buildTile(64, 3, -4).position;
    for (let k = 0; k <= SEG; k++) {
      expect(y(a, SEG, k)).toBe(y(right, 0, k));
      expect(y(a, k, SEG)).toBe(y(below, k, 0));
    }
  });

  it('morph exactly onto the parent tile', () => {
    const child = buildTile(64, 7, -9);
    const parent = buildTile(128, 3, -5).position; // Covers children (6..7, -10..-9).
    for (let j = 0; j <= SEG; j++) {
      for (let i = 0; i <= SEG; i++) {
        const px = (i + SEG) / 2;
        const pz = (j + SEG) / 2;
        const x0 = Math.floor(px);
        const z0 = Math.floor(pz);
        const x1 = Math.ceil(px);
        const z1 = Math.ceil(pz);
        const want = x0 !== x1 && z0 !== z1
          ? (y(parent, x1, z0) + y(parent, x0, z1)) / 2
          : (y(parent, x0, z0) + y(parent, x1, z1)) / 2;
        expect(child.morph[(j * N + i) * 2]).toBeCloseTo(want, 3);
      }
    }
  });

  it('stay close to the collision height between vertices', () => {
    const t = buildTile(64, 0, 0).position;
    for (let j = 0; j < SEG; j++) {
      for (let i = 0; i < SEG; i++) {
        // The middle of a quad lies on its b-c diagonal.
        const mid = (y(t, i + 1, j) + y(t, i, j + 1)) / 2;
        expect(Math.abs(mid - heightAt(i * 2 + 1, j * 2 + 1))).toBeLessThan(0.35);
      }
    }
  });

  it('have valid indices and no grass under water', () => {
    expect(Math.max(...tileIndex())).toBe(TILE_VERTS - 1);
    const lake = buildTile(64, 20, 15);
    expect(lake.maxY).toBeLessThan(WATER_Y);
    for (let i = 3; i < lake.color.length; i += 4) expect(lake.color[i]).toBeLessThan(8);
  });
});
