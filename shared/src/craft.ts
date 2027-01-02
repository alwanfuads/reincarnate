import { clamp } from './math';
import { maxHp, maxMp, rankOf } from './growth';
import { FORGED, GEAR, isGear, readGear, type GearId, type Wardrobe } from './gear';
import { readHomes, type Home, type PieceKind } from './homes';

/** What can lie in the bag. */
export const ITEMS = ['wood', 'bamboo', 'stone', 'straw', 'herb', 'mushroom', 'peach', 'soup', 'tonic', 'healing', 'qi', 'clay', 'ore', 'plank', 'brick', 'coal', 'iron', 'glass', 'gear', 'bun', 'feast', 'obsidian', 'everice', 'bone', 'orb'] as const;
export type ItemId = (typeof ITEMS)[number];
export const TOOLS = ['axe', 'pick', 'hammer', 'steelaxe', 'steelpick'] as const;
export type ToolId = (typeof TOOLS)[number];
export type Stock = Partial<Record<ItemId, number>>;

/** Everything a player owns. `n` counts changes, so the newer of two copies can be told. */
export interface Pack {
  n: number;
  items: Stock;
  tools: ToolId[];
  /** Forged weapons and armour, and what is in use of them. */
  gear: Wardrobe;
  weapon: GearId | null;
  armor: GearId | null;
  /** Inscriptions already read. */
  read: number[];
  /** 0..100; falls slowly, and hungry hands work at half speed. */
  fed: number;
  /** Seconds left of a tonic. */
  boost: number;
  /** Seconds the generators still run on the charcoal they were given. */
  power: number;
  homes: Home[];
  gold: number;
  /** Diamonds. */
  gems: number;
  /** Everything ever learned; the level follows from it. */
  exp: number;
  hp: number;
  mp: number;
}

/** Most of one kind a bag holds. */
export const STACK = 200;
/** Seconds from full to starving. */
const FULL_FOR = 45 * 60;
export const HUNGRY = 15;
export const BOOST = 5 * 60;
/** How long one piece of charcoal drives the generators, and the most they hold. */
export const COAL_RUNS = 10 * 60;
export const FULL_POWER = 6 * COAL_RUNS;

export const newPack = (): Pack => ({ n: 0, items: {}, tools: [], gear: {}, weapon: null, armor: null, read: [], fed: 80, boost: 0, power: 0, homes: [], gold: 100, gems: 10, exp: 0, hp: 100, mp: 60 });

/** Where something can be made: anywhere, over a fire, at one of the workplaces, or from the merchant's stall. */
export type Station = 'hand' | 'stove' | 'kitchen' | 'workbench' | 'kiln' | 'anvil' | 'merchant';
/** What a piece of furniture is good for. */
export const WORKPLACE: Partial<Record<PieceKind, readonly Station[]>> = {
  stove: ['stove'], range: ['stove'], kitchen: ['stove', 'kitchen'], workbench: ['workbench'], kiln: ['kiln'], anvil: ['anvil'],
};
/** Places where power from a generator turns out one more of everything. */
export const DRIVEN: readonly Station[] = ['workbench', 'kiln', 'anvil'];
export interface Recipe { make: ItemId | ToolId | GearId; count: number; needs: Stock; at: Station }
export const RECIPES: readonly Recipe[] = [
  { make: 'axe', count: 1, needs: { wood: 3, stone: 2, straw: 2 }, at: 'hand' },
  { make: 'pick', count: 1, needs: { wood: 3, stone: 3, straw: 2 }, at: 'hand' },
  { make: 'hammer', count: 1, needs: { wood: 2, stone: 2, straw: 1 }, at: 'hand' },
  { make: 'soup', count: 1, needs: { mushroom: 3, herb: 1 }, at: 'stove' },
  { make: 'tonic', count: 1, needs: { herb: 3, bamboo: 1 }, at: 'stove' },
  { make: 'healing', count: 1, needs: { herb: 2, peach: 1 }, at: 'stove' },
  { make: 'qi', count: 1, needs: { herb: 2, mushroom: 2 }, at: 'stove' },
  { make: 'bun', count: 2, needs: { mushroom: 2, herb: 1, straw: 2 }, at: 'kitchen' },
  { make: 'feast', count: 1, needs: { mushroom: 3, peach: 2, herb: 1 }, at: 'kitchen' },
  { make: 'plank', count: 2, needs: { wood: 3 }, at: 'workbench' },
  { make: 'gear', count: 1, needs: { iron: 1, plank: 2 }, at: 'workbench' },
  { make: 'coal', count: 2, needs: { wood: 4 }, at: 'kiln' },
  { make: 'brick', count: 2, needs: { clay: 2, wood: 1 }, at: 'kiln' },
  { make: 'iron', count: 1, needs: { ore: 2, coal: 1 }, at: 'kiln' },
  { make: 'glass', count: 1, needs: { stone: 4, coal: 1 }, at: 'kiln' },
  { make: 'steelaxe', count: 1, needs: { iron: 3, plank: 1 }, at: 'anvil' },
  { make: 'steelpick', count: 1, needs: { iron: 3, plank: 1 }, at: 'anvil' },
  { make: 'ironblade', count: 1, needs: { iron: 4, plank: 1 }, at: 'anvil' },
  { make: 'ironmail', count: 1, needs: { iron: 6, straw: 4 }, at: 'anvil' },
  { make: 'obsidianblade', count: 1, needs: { obsidian: 8, iron: 2, plank: 1 }, at: 'anvil' },
  { make: 'obsidianmail', count: 1, needs: { obsidian: 10, iron: 3, bone: 2 }, at: 'anvil' },
  { make: 'iceblade', count: 1, needs: { everice: 8, obsidian: 4, iron: 2 }, at: 'anvil' },
  { make: 'icemail', count: 1, needs: { everice: 10, iron: 4, bone: 4 }, at: 'anvil' },
  { make: 'straw', count: 4, needs: { wood: 5 }, at: 'merchant' },
  { make: 'bamboo', count: 4, needs: { wood: 5 }, at: 'merchant' },
  { make: 'mushroom', count: 2, needs: { stone: 5 }, at: 'merchant' },
  { make: 'peach', count: 2, needs: { herb: 1 }, at: 'merchant' },
  { make: 'herb', count: 1, needs: { stone: 8 }, at: 'merchant' },
  { make: 'clay', count: 3, needs: { stone: 6 }, at: 'merchant' },
  { make: 'ore', count: 1, needs: { stone: 10 }, at: 'merchant' },
];

/** What each part of a house costs. */
export const COSTS: Record<PieceKind, Stock> = {
  floor: { wood: 3, stone: 1 }, wall: { wood: 3 }, window: { wood: 2, bamboo: 1 }, door: { wood: 3, bamboo: 1 }, rail: { bamboo: 2 },
  stairs: { wood: 2, stone: 2 }, roof: { wood: 2, stone: 2 }, stove: { stone: 6, wood: 2 }, bed: { wood: 4, straw: 6 }, table: { wood: 4 }, lantern: { bamboo: 2, straw: 1 },
  chair: { wood: 3, straw: 1 }, throne: { plank: 6, iron: 2, gear: 1 }, shelf: { wood: 4 }, rug: { straw: 6, herb: 1 }, lamp: { iron: 1, glass: 1 },
  workbench: { wood: 8, stone: 2 }, kiln: { clay: 8, stone: 8 }, range: { brick: 6, iron: 1 }, kitchen: { brick: 6, plank: 4, iron: 1 }, anvil: { iron: 4, wood: 3 }, generator: { iron: 4, gear: 3, glass: 1, plank: 2 },
};

/** How filling food is. */
export const FOOD: Stock = { peach: 15, mushroom: 7, soup: 55, bun: 35, feast: 100 };
/** The better tool does all the plain one does. */
export const holds = (p: Pack, t: ToolId): boolean => p.tools.includes(t) || (t === 'axe' && p.tools.includes('steelaxe')) || (t === 'pick' && p.tools.includes('steelpick'));
/** Blows a job takes, with the tool at hand. */
export const blowsFor = (p: Pack, t: ToolId | null, n: number): number => ((t === 'axe' && p.tools.includes('steelaxe')) || (t === 'pick' && p.tools.includes('steelpick')) ? Math.ceil(n / 2) : n);

export const isTool = (v: unknown): v is ToolId => TOOLS.includes(v as ToolId);
export const count = (p: Pack, id: ItemId): number => p.items[id] ?? 0;
export const covers = (p: Pack, needs: Stock): boolean => ITEMS.every((i) => count(p, i) >= (needs[i] ?? 0));

/** Puts things into the bag; returns how many fitted. */
export function give(p: Pack, id: ItemId, n: number): number {
  const have = count(p, id);
  const got = Math.min(n, STACK - have);
  if (got <= 0) return 0;
  p.items[id] = have + got;
  p.n++;
  return got;
}

/** Takes the whole list or nothing. */
export function spend(p: Pack, needs: Stock): boolean {
  if (!covers(p, needs)) return false;
  for (const i of ITEMS) {
    const n = needs[i];
    if (!n) continue;
    const left = count(p, i) - n;
    if (left) p.items[i] = left;
    else delete p.items[i];
  }
  p.n++;
  return true;
}

export function canMake(p: Pack, r: Recipe, near: readonly Station[]): boolean {
  if (r.at !== 'hand' && !near.includes(r.at)) return false;
  return covers(p, r.needs) && (isGear(r.make) ? !p.gear[r.make] : isTool(r.make) ? !p.tools.includes(r.make) : count(p, r.make) + r.count <= STACK);
}

/** `driven`: a running generator stands close by. */
export function make(p: Pack, r: Recipe, near: readonly Station[], driven = false): boolean {
  if (!canMake(p, r, near) || !spend(p, r.needs)) return false;
  if (isGear(r.make)) {
    // Something new goes into the hand, or on the body, at once.
    p.gear[r.make] = { wear: FORGED[r.make].lasts, level: 0 };
    p[FORGED[r.make].slot] = r.make;
  } else if (isTool(r.make)) p.tools.push(r.make);
  else give(p, r.make, r.count + (driven && DRIVEN.includes(r.at) ? 1 : 0));
  return true;
}

/** Eats or drinks one. */
export function consume(p: Pack, id: ItemId): boolean {
  const food = FOOD[id];
  if (id === 'healing' || id === 'qi') {
    const { level } = rankOf(p.exp);
    const [key, top, share] = id === 'healing' ? ['hp', maxHp(level), 0.5] as const : ['mp', maxMp(level), 0.6] as const;
    if (p[key] >= top * 0.99 || !spend(p, { [id]: 1 })) return false;
    p[key] = Math.min(top, p[key] + top * share);
    return true;
  }
  if (id !== 'tonic' && (food === undefined || p.fed >= 99)) return false;
  if (!spend(p, { [id]: 1 })) return false;
  if (id === 'tonic' || id === 'feast') p.boost = BOOST;
  p.fed = clamp(p.fed + (food ?? 0), 0, 100);
  return true;
}

/** Feeds the generators one piece of charcoal. */
export function stoke(p: Pack): boolean {
  if (p.power + COAL_RUNS > FULL_POWER || !spend(p, { coal: 1 })) return false;
  p.power += COAL_RUNS;
  return true;
}

/** Time passes. */
export function live(p: Pack, dt: number): void {
  p.fed = Math.max(0, p.fed - (100 / FULL_FOR) * dt);
  p.boost = Math.max(0, p.boost - dt);
  p.power = Math.max(0, p.power - dt);
}

/** Seconds one blow takes. */
export const pace = (p: Pack): number => (p.fed < HUNGRY ? 1.9 : 0.95);
/** What a job really brings. */
export const bounty = (p: Pack, n: number): number => Math.max(1, Math.round(n * (p.boost > 0 ? 1.5 : 1)));

/** What a newcomer should do next, so that nobody stands in the valley without an idea. */
export type GoalId = 'gather' | 'axe' | 'chop' | 'hammer' | 'floor' | 'walls' | 'roof' | 'bed' | 'workbench' | 'kiln' | 'anvil' | 'generator';
export function nextGoal(p: Pack): { id: GoalId; needs?: Stock } | null {
  const pieces = p.homes.flatMap((h) => h.pieces);
  const has = (...k: PieceKind[]) => pieces.filter((q) => k.includes(q.k)).length;
  if (has('bed')) {
    const next = (['workbench', 'kiln', 'anvil', 'generator'] as const).find((k) => !has(k));
    return next ? { id: next, needs: COSTS[next] } : null;
  }
  if (!p.tools.includes('axe')) return covers(p, RECIPES[0]!.needs) ? { id: 'axe' } : { id: 'gather', needs: RECIPES[0]!.needs };
  if (!p.tools.includes('hammer')) return covers(p, RECIPES[2]!.needs) ? { id: 'hammer' } : { id: 'gather', needs: RECIPES[2]!.needs };
  if (!has('floor')) return count(p, 'wood') >= 12 ? { id: 'floor' } : { id: 'chop', needs: { wood: 12 } };
  if (has('wall', 'window', 'door') < 4) return { id: 'walls' };
  if (!has('roof')) return { id: 'roof' };
  return { id: 'bed' };
}

/** Checks a pack from storage or the network. Null when it makes no sense. */
export function readPack(v: unknown): Pack | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const num = (n: unknown, lo: number, hi: number): number | null => (typeof n === 'number' && Number.isFinite(n) ? clamp(n, lo, hi) : null);
  const [n, fed, boost] = [num(o.n, 0, 2 ** 40), num(o.fed, 0, 100), num(o.boost, 0, BOOST)];
  const homes = readHomes(o.homes);
  if (n === null || fed === null || boost === null || !homes || typeof o.items !== 'object' || o.items === null || !Array.isArray(o.tools)) return null;
  const items: Stock = {};
  for (const i of ITEMS) {
    const c = Math.floor(num((o.items as Stock)[i], 0, STACK) ?? 0);
    if (c > 0) items[i] = c;
  }
  // Bags from before there was money or strength start with the same as a newcomer.
  const fresh = newPack();
  const [gold, gems, exp] = [num(o.gold, 0, 1e9) ?? fresh.gold, num(o.gems, 0, 1e6) ?? fresh.gems, num(o.exp, 0, 1e7) ?? 0].map(Math.floor) as [number, number, number];
  const { level } = rankOf(exp);
  const [hp, mp] = [num(o.hp, 1, maxHp(level)) ?? maxHp(level), num(o.mp, 0, maxMp(level)) ?? maxMp(level)];
  const power = num(o.power, 0, FULL_POWER) ?? 0;
  const gear = readGear(o.gear);
  const use = (slot: 'weapon' | 'armor'): GearId | null => GEAR.find((g) => g === o[slot] && gear[g] && FORGED[g].slot === slot) ?? null;
  const read = Array.isArray(o.read) ? [...new Set((o.read as unknown[]).filter((r): r is number => Number.isInteger(r) && (r as number) >= 0 && (r as number) < 64))] : [];
  return { gear, weapon: use('weapon'), armor: use('armor'), read, power, gold, gems, exp, hp, mp, n: Math.floor(n), items, tools: TOOLS.filter((t) => (o.tools as unknown[]).includes(t)), fed, boost, homes };
}
