import { beforeAll, describe, expect, it } from 'vitest';
import {
  CELL, COAL_RUNS, FIXED_DT, OFFERS, PIECES, RECIPES, ROOMS, ROOM_Y, WORKPLACE, WORTH, blowsFor, count, createPlayerState, doorNear, give, holds, homeSeats, isEdge, isGear, isTool, make, newPack, roomAt, seatNear, slot, stepPlayer, stoke,
  type InputCommand, type ItemId, type PlayerState, type Station,
} from '../src/index';
import { Physics } from '../src/physics';

const still: InputCommand = { moveX: 0, moveY: 0, viewYaw: 0, sprint: false, jump: false, use: false };
let w: Physics;
beforeAll(async () => { w = await Physics.create(); });
const press = (s: PlayerState) => {
  stepPlayer(s, { ...still, use: true }, w, FIXED_DT);
  for (let t = 0; t < 0.5; t += FIXED_DT) stepPlayer(s, still, w, FIXED_DT);
};
const walk = (s: PlayerState, x: number, z: number, secs = 6): number => {
  for (let t = 0; t < secs && Math.hypot(x - s.x, z - s.z) > 0.25; t += FIXED_DT) stepPlayer(s, { ...still, moveY: 1, viewYaw: Math.atan2(s.x - x, s.z - z) }, w, FIXED_DT);
  return Math.hypot(x - s.x, z - s.z);
};

describe('rooms in old buildings', () => {
  it('are furnished without anything in the way', () => {
    for (const r of ROOMS) {
      const names = r.home.pieces.map(slot);
      expect(new Set(names).size, r.id).toBe(names.length);
      for (const p of r.home.pieces) expect(p.i >= 0 && p.j >= 0 && p.i < r.w && p.j < r.d, `${r.id} ${p.k}`).toBe(true);
      expect(r.home.pieces.some((p) => p.i === Math.floor(r.w / 2) && p.j === r.d - 1 && p.k !== 'rug'), `${r.id} door`).toBe(false);
      for (const q of ROOMS) if (q !== r) expect(Math.abs(q.home.x - r.home.x) > (q.w + r.w) * CELL / 2 + 2 || Math.abs(q.home.z - r.home.z) > (q.d + r.d) * CELL / 2 + 2, `${r.id} ${q.id}`).toBe(true);
    }
  });

  it('can be entered and left through every door, and their middle is reachable', () => {
    for (const r of ROOMS) {
      const name = `${r.id} ${r.outside.x.toFixed(0)},${r.outside.z.toFixed(0)}`;
      const s = { ...createPlayerState(r.outside.x, r.outside.z, w), y: r.outside.y + 0.05 };
      for (let t = 0; t < 1; t += FIXED_DT) stepPlayer(s, still, w, FIXED_DT);
      expect(s.mode, name).toBe('ground');
      expect(Math.abs(s.y - r.outside.y), `${name} stands at ${s.y}, not ${r.outside.y}`).toBeLessThan(0.35);
      expect(Math.hypot(s.x - r.outside.x, s.z - r.outside.z), name).toBeLessThan(0.3);
      press(s);
      expect(roomAt(s.x, s.y, s.z), name).toBe(r);
      expect(s.y, name).toBeCloseTo(ROOM_Y, 1);
      expect(walk(s, r.inside.x, r.inside.z - CELL), name).toBeLessThan(0.3);
      // Walls hold.
      walk(s, r.inside.x, r.inside.z);
      walk(s, r.inside.x, r.inside.z + 20, 3);
      expect(roomAt(s.x, s.y, s.z), name).toBe(r);
      walk(s, r.inside.x, r.inside.z);
      press(s);
      expect(Math.abs(s.y - r.outside.y), name).toBeLessThan(0.4);
      // And away from the building.
      expect(walk(s, r.outside.x + Math.sin(r.outside.yaw) * 1.2, r.outside.z + Math.cos(r.outside.yaw) * 1.2), `${name} away`).toBeLessThan(0.3);
    }
  }, 60000);

  it('have chairs one can sit on and get up from', () => {
    for (const r of ROOMS) for (const q of homeSeats(r.home)) {
      const s = { ...createPlayerState(q.x, q.z, w), x: q.x + Math.sin(q.yaw) * (q.back ? 0.7 : -0.6), z: q.z + Math.cos(q.yaw) * (q.back ? 0.7 : -0.6), y: ROOM_Y + 0.02 };
      const from = [s.x, s.z] as const;
      press(s);
      expect(s.mode, r.id).toBe('sit');
      for (let t = 0; t < 0.5; t += FIXED_DT) stepPlayer(s, { ...still, moveY: 1 }, w, FIXED_DT);
      expect(s.mode, r.id).toBe('ground');
      // Free again, not stuck in the furniture.
      let free = false;
      for (const a of [0, 1.57, 3.14, 4.71]) {
        const t = { ...s };
        walk(t, t.x + Math.sin(a) * 3, t.z + Math.cos(a) * 3, 1.5);
        free ||= Math.hypot(t.x - s.x, t.z - s.z) > 0.5;
      }
      expect(free, `${r.id} ${from}`).toBe(true);
    }
  }, 60000);

  it('offer a bed, a fire and a seat where people live, and every workplace somewhere', () => {
    for (const r of ROOMS) if (['manor', 'cottage', 'hut', 'throne', 'chamber', 'forge'].includes(r.id)) expect(r.home.pieces.some((p) => p.k === 'bed'), r.id).toBe(true);
    const all = new Set(ROOMS.flatMap((r) => r.home.pieces.map((p) => p.k)));
    for (const k of ['bed', 'chair', 'throne', 'table', 'kitchen', 'range', 'kiln', 'workbench', 'anvil', 'generator', 'lamp'] as const) expect(all.has(k), k).toBe(true);
    expect(doorNear(0, 0, 0)).toBeUndefined();
    expect(seatNear(0, ROOM_Y, 0)).toBeUndefined();
  });
});

describe('workplaces', () => {
  const everywhere: Station[] = ['hand', 'merchant', ...new Set(Object.values(WORKPLACE).flat())];
  it('lead from sticks and clay to steel and light, with nothing missing in between', () => {
    const have = new Set<string>(['wood', 'bamboo', 'stone', 'straw', 'herb', 'mushroom', 'peach', 'clay', 'ore', 'obsidian', 'everice', 'bone', 'orb']);
    for (let i = 0; i < 6; i++) for (const r of RECIPES) if (everywhere.includes(r.at) && Object.keys(r.needs).every((n) => have.has(n))) have.add(r.make);
    for (const r of RECIPES) expect(have.has(r.make), r.make).toBe(true);
    expect(PIECES.filter(isEdge).length).toBe(4);
  });

  it('give one more with power, and better tools halve the work', () => {
    const p = newPack();
    give(p, 'wood', 6);
    const plank = RECIPES.find((r) => r.make === 'plank')!;
    expect(make(p, plank, ['hand'])).toBe(false);
    make(p, plank, ['workbench']);
    expect(count(p, 'plank')).toBe(2);
    make(p, plank, ['workbench'], true);
    expect(count(p, 'plank')).toBe(5);
    expect(stoke(p)).toBe(false);
    give(p, 'coal', 9);
    for (let i = 0; i < 9; i++) stoke(p);
    expect([p.power, count(p, 'coal')]).toEqual([6 * COAL_RUNS, 3]);
    p.tools = ['steelaxe'];
    expect([holds(p, 'axe'), holds(p, 'pick'), blowsFor(p, 'axe', 4), blowsFor(p, 'pick', 4)]).toEqual([true, false, 2, 4]);
  });

  it('never turn bought goods into gold', () => {
    const price = new Map<ItemId, number>();
    for (const o of OFFERS) if (o.item !== 'gold' && o.gold) price.set(o.item, Math.min(price.get(o.item) ?? Infinity, o.gold / o.count));
    for (let i = 0; i < 8; i++) for (const r of RECIPES) {
      if (isTool(r.make) || isGear(r.make)) continue;
      const cost = Object.entries(r.needs).reduce((a, [k, n]) => a + (price.get(k as ItemId) ?? Infinity) * n!, 0) / (r.count + (['workbench', 'kiln', 'anvil'].includes(r.at) ? 1 : 0));
      if (cost < (price.get(r.make) ?? Infinity)) price.set(r.make, cost);
    }
    for (const [id, cost] of price) expect(WORTH[id], `${id} costs ${cost}`).toBeLessThan(cost);
  });
});
