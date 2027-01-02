import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, WATER_Y } from '../src/constants';
import { createPlayerState, stepPlayer } from '../src/movement';
import { Physics } from '../src/physics';
import { LOTS, SOURCES, SPIRES, bankDistance, valleyWeight } from '../src/river-valley';
import { FOXES, GARDEN_BRIDGES, GARDEN_CREEKS, HALLS, LEVEL, SAKURA, sakuraWeight } from '../src/sanctuary';
import { FOOTBRIDGES, dominantBiome, footbridgeY, heightAt } from '../src/terrain';

let world: Physics;
beforeAll(async () => {
  world = await Physics.create();
});
const px = (u: number, v: number): [number, number] => [(u - 881) * 0.386, 212 + v * 0.386];

/** Runs along local waypoints; returns the index of the first one it cannot reach, or -1. */
function walk(points: readonly (readonly [number, number])[]): { stuck: number; x: number; y: number; z: number } {
  const s = createPlayerState(SAKURA.x - points[0]![0], SAKURA.z - points[0]![1], world);
  for (let i = 1; i < points.length; i++) {
    const [tx, tz] = [SAKURA.x - points[i]![0], SAKURA.z - points[i]![1]];
    let left = 60 * 60;
    while (Math.hypot(tx - s.x, tz - s.z) > 1.2) {
      if (!left--) return { stuck: i, x: SAKURA.x - s.x, y: s.y, z: SAKURA.z - s.z };
      stepPlayer(s, { moveX: 0, moveY: 1, viewYaw: Math.atan2(-(tx - s.x), -(tz - s.z)), sprint: i % 2 === 0, jump: false }, world, FIXED_DT);
    }
  }
  return { stuck: -1, x: SAKURA.x - s.x, y: s.y, z: SAKURA.z - s.z };
}

describe('sanctuary and river valley', () => {
  it('leave the starting valley alone', () => {
    for (let x = -260; x <= 260; x += 20) for (let z = -260; z <= 260; z += 20) {
      expect(sakuraWeight(x, z)).toBe(0);
      expect(valleyWeight(SAKURA.x - x, SAKURA.z - z)).toBe(0);
    }
  });

  it('name their own regions', () => {
    expect(dominantBiome(SAKURA.x, SAKURA.z - 100)).toBe('sakura');
    expect(dominantBiome(SAKURA.x + 33, SAKURA.z - 405)).toBe('river');
  });

  it('keep buildings and pillars on dry land', () => {
    for (const l of LOTS) {
      if (l.model === 'boathouse') continue;
      expect(bankDistance(l.x, l.z), l.model).toBeGreaterThan(Math.max(l.hx, l.hz));
      expect(Math.abs(heightAt(SAKURA.x - l.x, SAKURA.z - l.z) - l.y), l.model).toBeLessThan(0.9);
    }
    for (const [x, z] of SPIRES) expect(bankDistance(x, z), `${x} ${z}`).toBeGreaterThan(0);
  });

  it('can be crossed on foot from the jetty to the castle', () => {
    const r = walk([
      px(768, 655), px(768, 645), px(768, 622), px(757, 600), px(762, 560), px(764, 530), px(840, 485), px(950, 515), px(1060, 525), px(1094, 534), px(1222, 534), px(1300, 490),
      px(1240, 420), px(1200, 340), px(1130, 260), px(1120, 190), px(1040, 180), px(988, 172), px(890, 135), px(820, 103), px(800, 70), px(850, 30), px(887, -18),
      [0, 185], [0, 100],
    ]);
    expect(r.stuck, JSON.stringify(r)).toBe(-1);
  }, 20000);

  it('lets visitors climb from the plaza to the keep', () => {
    const r = walk([[0, 90], [-30, 82], [-46, 55], [-44, 20], [-20, 2], [0, -3], [0, -20], [0, -44], [0, -58], [0, -69.5]]);
    expect(r.stuck, JSON.stringify(r)).toBe(-1);
    expect(r.y).toBeGreaterThan(LEVEL.castle + 2);
  }, 20000);

  it('has a walkable pond bridge', () => {
    const r = walk([[2, 13], [20, 13], [38, 13]]);
    expect(r.stuck, JSON.stringify(r)).toBe(-1);
    expect(r.y).toBeGreaterThan(WATER_Y);
  });

  it('has solid walls and statues', () => {
    const f = FOXES[0]!;
    expect(walk([[f.x, f.z + 12 * f.size], [f.x, f.z]]).stuck).toBe(1);
    const k = HALLS.pavilion;
    expect(k.y).toBeGreaterThan(WATER_Y);
  }, 20000);
});

describe('water in the cherry gardens', () => {
  const ground = (x: number, z: number) => heightAt(SAKURA.x - x, SAKURA.z - z);

  it('only ever runs downhill, from the foot of a fall to a pond', () => {
    for (const creek of GARDEN_CREEKS) {
      for (let i = 1; i < creek.length; i++) expect(creek[i]![2]).toBeLessThanOrEqual(creek[i - 1]![2]);
      for (const [x, z, bed] of creek) expect(ground(x, z)).toBeCloseTo(bed, 1);
    }
  });

  it('is crossed on bridges that stand clear of it', () => {
    for (const b of FOOTBRIDGES) {
      const mid = footbridgeY(b, 0.5);
      expect(mid).toBeGreaterThan(WATER_Y + 0.8);
      expect(mid - heightAt((b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2)).toBeGreaterThan(0.3);
    }
    for (const b of GARDEN_BRIDGES) {
      const [ux, uz] = [(b.b[0] - b.a[0]) * 0.4, (b.b[1] - b.a[1]) * 0.4];
      const r = walk([[b.a[0] - ux, b.a[1] - uz], [b.x, b.z], [b.b[0] + ux, b.b[1] + uz]]);
      expect(r.stuck, JSON.stringify(r)).toBe(-1);
      // Whoever falls in beside the bridge can wade out again on both banks.
      for (const side of [-4, 4]) for (const end of [b.a, b.b]) {
        const len = Math.hypot(ux, uz);
        const [ox, oz] = [(-uz / len) * side, (ux / len) * side];
        const out = walk([[b.x + ox, b.z + oz], [b.x + (end[0] - b.x) * 1.7 + ox, b.z + (end[1] - b.z) * 1.7 + oz]]);
        expect(out.stuck, JSON.stringify([side, out])).toBe(-1);
      }
    }
  }, 20000);
});

describe('the river', () => {
  it('runs unbroken from its falls and the gardens out through the gorge', () => {
    const step = 3;
    const wet = (i: number, j: number) => heightAt(SAKURA.x - i * step, SAKURA.z - j * step) < WATER_Y - 0.2;
    const seen = new Set<string>();
    const queue: [number, number][] = [[Math.round(SOURCES[0].x1 / step), Math.round(SOURCES[0].z1 / step)]];
    while (queue.length) {
      const [i, j] = queue.pop()!;
      // Past the gorge the water runs on to the sea.
      if (Math.abs(i * step) > 520 || j * step > 860 || j * step < -60 || seen.has(`${i},${j}`) || !wet(i, j)) continue;
      seen.add(`${i},${j}`);
      queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
    }
    const reached = (x: number, z: number) => [-2, -1, 0, 1, 2].some((a) => [-2, -1, 0, 1, 2].some((b) => seen.has(`${Math.round(x / step) + a},${Math.round(z / step) + b}`)));
    expect(reached(SOURCES[1].x1 + 6, SOURCES[1].z1), 'western fall').toBe(true);
    expect(reached(27, 150), 'brook from the gardens').toBe(true);
    expect(reached(102, 400), 'old channel').toBe(true);
    expect(reached(140, 740), 'gorge').toBe(true);
  }, 20000);
});
