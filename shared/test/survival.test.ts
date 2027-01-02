import { beforeAll, describe, expect, it } from 'vitest';
import {
  CELL, Kind, COSTS, FIXED_DT, PIECES, RAISE, RECIPES, TOOLS, WALL, canMake, consume, count, createPlayerState, findsIn, give, heightAt, into, live, make, newPack, nextGoal, out, pace, plan, propKey, propsNear,
  readPack, removable, roofShell, sourceOf, spend, stepPlayer, underFloor, type Home, type InputCommand, type PieceKind,
} from '../src/index';
import { Physics } from '../src/physics';

const NONE = new Set<string>();
const recipe = (id: string) => RECIPES.find((r) => r.make === id)!;
/** Level and open ground in the valley's meadow. */
const SPOT: [number, number] = [-40, 50];
const house = (): Home => {
  const homes: Home[] = [];
  const put = (k: PieceKind, i: number, j: number, r = 0) => {
    const at: [number, number] = homes[0] ? out(homes[0], (i - (['wall', 'window', 'door', 'rail'].includes(k) && !r ? 0.5 : 0)) * CELL, (j - (['wall', 'window', 'door', 'rail'].includes(k) && r ? 0.5 : 0)) * CELL) : SPOT;
    const p = plan(homes, k, ...at, 0.5, r, all);
    expect(p.problem, `${k} ${i},${j}`).toBeNull();
    expect([p.piece.i, p.piece.j], k).toEqual([i, j]);
    if (p.fresh) homes.push(p.home);
    p.home.pieces.push(p.piece);
  };
  for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) put('floor', i, j);
  for (const [i, j, r] of [[0, 0, 0], [0, 1, 0], [2, 0, 0], [2, 1, 0], [0, 0, 1], [1, 0, 1], [0, 2, 1]] as const) put('wall', i, j, r);
  put('door', 1, 2, 1);
  for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) put('roof', i, j);
  return homes[0]!;
};
/** Every tree and rock around the spot, as if somebody had cleared it. */
const all = new Set<string>();

beforeAll(() => {
  for (let z = -1; z <= 2; z++) for (let x = -2; x <= 1; x++) {
    const p = propsNear(x, z);
    for (let k = 0; k < p.length; k += 8) all.add(propKey(p[k]!, p[k + 2]!));
  }
});

describe('the bag', () => {
  it('turns what lies around into tools, and never into less than nothing', () => {
    const p = newPack();
    expect(make(p, recipe('axe'), ['hand'])).toBe(false);
    for (const [id, n] of [['wood', 5], ['stone', 4], ['straw', 3]] as const) give(p, id, n);
    expect(make(p, recipe('axe'), ['hand'])).toBe(true);
    expect(p.tools).toEqual(['axe']);
    expect(p.items).toEqual({ wood: 2, stone: 2, straw: 1 });
    // One axe is enough.
    for (const id of ['wood', 'stone', 'straw'] as const) give(p, id, 50);
    expect(canMake(p, recipe('axe'), ['hand'])).toBe(false);
    expect(spend(p, { wood: 999 })).toBe(false);
    expect(count(p, 'wood')).toBe(52);
    expect(give(p, 'wood', 999)).toBe(148);
  });

  it('needs a fire for cooking, and food keeps the hands quick', () => {
    const p = newPack();
    give(p, 'mushroom', 3);
    give(p, 'herb', 1);
    expect(make(p, recipe('soup'), ['hand'])).toBe(false);
    expect(make(p, recipe('soup'), ['hand', 'stove'])).toBe(true);
    for (let i = 0; i < 3000; i++) live(p, 1);
    expect(p.fed).toBe(0);
    const slow = pace(p);
    expect(consume(p, 'soup')).toBe(true);
    expect(pace(p)).toBeLessThan(slow);
    expect(consume(p, 'soup')).toBe(false);
  });

  it('never trades in circles for a profit', () => {
    const swaps = RECIPES.filter((r) => r.at === 'merchant');
    for (const a of swaps) for (const b of swaps) {
      const back = b.needs[a.make as 'wood'];
      if (back && a.needs[b.make as 'wood']) expect((a.count / back) * b.count).toBeLessThan(a.needs[b.make as 'wood']!);
    }
  });

  it('survives storage, and refuses nonsense', () => {
    const p = { ...newPack(), homes: [house()], tools: ['axe' as const] };
    give(p, 'wood', 7);
    expect(readPack(JSON.parse(JSON.stringify(p)))).toEqual(p);
    for (const bad of [null, {}, { ...p, fed: 'x' }, { ...p, homes: [{}] }, { ...p, homes: [{ ...p.homes[0]!, x: NaN }] }, { ...p, homes: [{ ...p.homes[0]!, pieces: [{ k: 'tower', i: 0, j: 0, r: 0 }] }] }]) expect(readPack(bad)).toBeNull();
    const two = { k: 'floor', i: 0, j: 0, r: 0 };
    expect(readPack({ ...p, homes: [{ ...p.homes[0]!, pieces: [two, two] }] })).toBeNull();
    expect(readPack({ ...p, items: { wood: 1e9, gold: 5 }, tools: ['axe', 'bomb'] })).toMatchObject({ items: { wood: 200 }, tools: ['axe'] });
  });

  it('always knows the next step until there is a home', () => {
    const p = newPack();
    expect(nextGoal(p)!.id).toBe('gather');
    p.tools = [...TOOLS];
    expect(nextGoal(p)!.id).toBe('chop');
    p.homes = [house()];
    expect(nextGoal(p)!.id).toBe('bed');
    p.homes[0]!.pieces.push({ k: 'bed', i: 0, j: 0, r: 0 });
    for (const k of ['workbench', 'kiln', 'anvil', 'generator'] as const) {
      expect(nextGoal(p)!.id).toBe(k);
      p.homes[0]!.pieces.push({ k, i: 1, j: 1, r: 0 });
    }
    expect(nextGoal(p)).toBeNull();
  });
});

describe('the land', () => {
  it('has everything for a first axe close to the arrival', () => {
    const sum: Record<string, number> = {};
    for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) for (const f of findsIn(x, z)) {
      if (Math.hypot(f.x, f.z) > 60) continue;
      sum[f.item] = (sum[f.item] ?? 0) + f.n;
      expect(f.y).toBeCloseTo(heightAt(f.x, f.z), 5);
    }
    for (const [id, n] of Object.entries(RECIPES[0]!.needs)) expect(sum[id] ?? 0, id).toBeGreaterThanOrEqual(n * 2);
  });

  it('gives wood for trees, stone for rocks and nothing for shrubs', () => {
    const p = new Float32Array([0, 0, 0, 1, 0, 0, 2, 1, 5, 0, 0, 0.9, 0, 0, Kind.rock, 0.7, 9, 0, 0, 0.2, 0, 0, 1, 0.2]);
    expect(sourceOf(p, 0, false)).toMatchObject({ work: 'chop', tool: 'axe', item: 'wood' });
    expect(sourceOf(p, 8, false)).toMatchObject({ work: 'mine', tool: 'pick', item: 'stone' });
    expect(sourceOf(p, 16, false)).toBeNull();
  });
});

describe('houses', () => {
  it('are measured in their own axes', () => {
    const h: Home = { x: 3, y: 0, z: -4, yaw: 0.7, pieces: [] };
    const [u, v] = into(h, ...out(h, 1.5, -2.5));
    expect(u).toBeCloseTo(1.5);
    expect(v).toBeCloseTo(-2.5);
  });

  it('stand on their floor, and nothing floats', () => {
    const h = house();
    expect(h.y).toBeGreaterThanOrEqual(heightAt(h.x, h.z) + RAISE - 1e-6);
    const at = (k: PieceKind) => h.pieces.find((p) => p.k === k)!;
    expect(removable(h, at('floor'))).toBe('holds');
    expect(removable(h, at('roof'))).toBeNull();
    const walls = h.pieces.filter((p) => p.k === 'wall' || p.k === 'door');
    const bare: Home = { ...h, pieces: h.pieces.filter((p) => !walls.slice(1).includes(p)) };
    expect(removable(bare, walls[0]!)).toBe('holds');
    expect(plan([h], 'wall', ...out(h, 30, 0), 0, 0, all).problem).not.toBeNull();
    expect(underFloor([h], h.x, h.z)).toBe(true);
    expect(underFloor([h], ...out(h, -2, 0))).toBe(false);
  });

  it('leave old places, water and standing trees alone', () => {
    expect(plan([], 'floor', 9.5, -1, 0, 0, NONE).problem).toBe('sacred');
    expect(plan([], 'floor', 1.5, -26, 0, 0, NONE).problem).toBe('sacred');
    const p = propsNear(-1, 0);
    let tree = -1;
    for (let k = 0; k < p.length && tree < 0; k += 8) if (p[k + 6]! < 7 && p[k + 3]! > 0.6 && ['inWay'].includes(plan([], 'floor', p[k]!, p[k + 2]!, 0, 0, NONE).problem ?? '')) tree = k;
    expect(tree).toBeGreaterThanOrEqual(0);
    expect(plan([], 'floor', p[tree]!, p[tree + 2]!, 0, 0, all).problem).not.toBe('inWay');
  });

  it('have a closed roof that clears the walls and reaches past them', () => {
    const h = house();
    const { positions, indices } = roofShell(h)!;
    expect(indices.length).toBeGreaterThan(300);
    let [low, far] = [Infinity, 0];
    for (let i = 0; i < positions.length; i += 3) {
      const [u, y, v] = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
      const inside = Math.min(u + 1, 3 - u, v + 1, 3 - v);
      if (inside >= 0) low = Math.min(low, y - h.y);
      far = Math.max(far, -inside);
    }
    expect(low).toBeGreaterThan(WALL - 0.05);
    expect(far).toBeCloseTo(0.75, 2);
  });

  it('can be entered by the steps and the door, but not through a wall', async () => {
    const h = house();
    // Steps in front of the door, which is on the far side of square (1, 1).
    const s = plan([h], 'stairs', ...out(h, 2, 3.6), 0, 0, all);
    expect(s.problem).toBeNull();
    h.pieces.push(s.piece);
    const w = await Physics.create();
    w.setGone(all);
    w.setHomes([h]);
    const go = (from: [number, number], to: [number, number], y?: number) => {
      const p = createPlayerState(...out(h, ...from), w);
      if (y !== undefined) p.y = y;
      const [x, z] = out(h, ...to);
      const cmd: InputCommand = { moveX: 0, moveY: 1, viewYaw: 0, sprint: false, jump: false, use: false };
      for (let t = 0; t < 6 && Math.hypot(x - p.x, z - p.z) > 0.3; t += FIXED_DT) stepPlayer(p, { ...cmd, viewYaw: Math.atan2(p.x - x, p.z - z) }, w, FIXED_DT);
      return { left: Math.hypot(x - p.x, z - p.z), y: p.y };
    };
    const inside = go([2, 7], [2, 1.5]);
    expect(inside.left).toBeLessThan(0.35);
    expect(inside.y).toBeCloseTo(h.y, 1);
    expect(go([0, 0], [0, -5], h.y + 0.03).left).toBeGreaterThan(2);
    w.setHomes([]);
    expect(go([0, 5], [0, -4]).left).toBeLessThan(0.35);
  }, 30000);

  it('cost something for every piece', () => {
    for (const k of PIECES) expect(Object.values(COSTS[k]).reduce((a, b) => a + b, 0), k).toBeGreaterThan(1);
  });
});
