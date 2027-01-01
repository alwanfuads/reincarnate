import { describe, expect, it } from 'vitest';
import { SEG, buildTile, thinIndex, tileIndex } from '../src/world/tile';

const N = SEG + 1;

describe('sparse ground', () => {
  const tiles = [buildTile(64, 9, -11), buildTile(256, 2, -3), buildTile(512, -2, 1)];

  /** Signed area seen from above, and how often each inner edge is used. */
  const inspect = (t: (typeof tiles)[number], idx: Uint16Array) => {
    let area = 0;
    const edges = new Map<string, number>();
    for (let k = 0; k < idx.length; k += 3) {
      const v = [idx[k]!, idx[k + 1]!, idx[k + 2]!];
      if (v.some((i) => i >= N * N)) continue;
      const [a, b, c] = v.map((i) => [t.position[i * 3]!, t.position[i * 3 + 2]!]) as [number[], number[], number[]];
      const s = ((b[1]! - a[1]!) * (c[0]! - a[0]!) - (b[0]! - a[0]!) * (c[1]! - a[1]!)) / 2;
      expect(s).toBeGreaterThan(0);
      area += s;
      for (const [p, q] of [[0, 1], [1, 2], [2, 0]] as const) edges.set(`${v[p]},${v[q]}`, (edges.get(`${v[p]},${v[q]}`) ?? 0) + 1);
    }
    return { area, edges };
  };

  it('covers the whole tile, facing up, without cracks', () => {
    for (const t of tiles) for (const tolerance of [0, 0.5, 5, 1000]) {
      const idx = thinIndex(t, tolerance);
      const { area, edges } = inspect(t, idx);
      const size = t.position[(N * N - 1) * 3]! - t.position[0]!;
      expect(area).toBeCloseTo(size * size, 2);
      const skirts = new Set<string>();
      for (let k = 0; k < idx.length; k += 3) if (idx[k + 2]! >= N * N && idx[k]! < N * N && idx[k + 1]! < N * N) skirts.add(`${idx[k]},${idx[k + 1]}`).add(`${idx[k + 1]},${idx[k]}`);
      for (const [e, n] of edges) {
        expect(n).toBe(1);
        // Every edge meets its neighbour exactly, or a skirt at the border.
        const back = e.split(',').reverse().join(',');
        expect(edges.has(back) || skirts.has(e)).toBe(true);
      }
    }
  });

  it('spends fewer triangles the more error is allowed', () => {
    const full = tileIndex().length;
    for (const t of tiles) {
      const [fine, rough] = [thinIndex(t, 0.5).length, thinIndex(t, 5).length];
      expect(rough).toBeLessThanOrEqual(fine);
      expect(fine).toBeLessThanOrEqual(full);
    }
  });
});
