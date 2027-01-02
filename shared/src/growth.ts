import { give, count, type ItemId, type Pack } from './craft';
import { clamp } from './math';

/** What a level asks for before the next one. */
export const expFor = (level: number): number => Math.round(40 * level ** 1.4);
export const MAX_LEVEL = 99;
export interface Rank { level: number; into: number; need: number }
/** Level, and how far into it, for all the experience somebody has gathered. */
export function rankOf(exp: number): Rank {
  let level = 1;
  let into = exp;
  while (level < MAX_LEVEL && into >= expFor(level)) into -= expFor(level++);
  return { level, into: Math.min(into, expFor(level)), need: expFor(level) };
}
export const maxHp = (level: number): number => 100 + 12 * (level - 1);
export const maxMp = (level: number): number => 60 + 6 * (level - 1);

/** Experience for honest work. */
export const EXP = { find: 3, pluck: 5, chop: 12, mine: 8, make: 8, tool: 25, build: 6, read: 30 } as const;
/** What a new level brings. */
export const LEVEL_GIFT = { gold: 50, gems: 3 } as const;
/** Returns how many levels were reached. */
export function learn(p: Pack, exp: number): number {
  const before = rankOf(p.exp).level;
  p.exp += exp;
  p.n++;
  const { level } = rankOf(p.exp);
  if (level > before) {
    p.gold += LEVEL_GIFT.gold * (level - before);
    p.gems += LEVEL_GIFT.gems * (level - before);
    p.hp = maxHp(level);
    p.mp = maxMp(level);
  }
  return level - before;
}

export const SKILL_COST = 25;
/** Fast falls hurt from here on, in metres per second; the umbrella prevents them. */
const SAFE_FALL = 17;
export const fallHurt = (speed: number): number => (speed <= SAFE_FALL ? 0 : Math.round((speed - SAFE_FALL) * 7));

/** Strength returns with time, as long as somebody has eaten. Hunger wears down, but does not kill. */
export function recover(p: Pack, dt: number, hungry: boolean): void {
  const { level } = rankOf(p.exp);
  const [hp, mp] = [maxHp(level), maxMp(level)];
  p.mp = clamp(p.mp + mp * 0.035 * dt, 0, mp);
  if (!hungry) p.hp = clamp(p.hp + hp * 0.012 * dt, 0, hp);
  else if (p.hp > hp * 0.25) p.hp = Math.max(hp * 0.25, p.hp - hp * 0.004 * dt);
}

/** Something on the shelf, for gold or for diamonds. Diamonds are only ever earned by playing. */
export interface Offer { item: ItemId | 'gold'; count: number; gold?: number; gems?: number }
export const OFFERS: readonly Offer[] = [
  { item: 'healing', count: 1, gold: 45 }, { item: 'qi', count: 1, gold: 36 }, { item: 'tonic', count: 1, gold: 80 }, { item: 'soup', count: 1, gold: 50 }, { item: 'peach', count: 1, gold: 12 },
  { item: 'wood', count: 10, gold: 60 }, { item: 'bamboo', count: 10, gold: 60 }, { item: 'stone', count: 10, gold: 30 }, { item: 'straw', count: 10, gold: 30 },
  { item: 'healing', count: 5, gems: 8 }, { item: 'qi', count: 5, gems: 7 }, { item: 'tonic', count: 3, gems: 9 }, { item: 'gold', count: 200, gems: 5 },
];
/** Gold the shop pays for one. */
export const WORTH: Readonly<Record<ItemId, number>> = { wood: 2, bamboo: 2, stone: 1, straw: 1, herb: 6, mushroom: 2, peach: 3, soup: 18, tonic: 30, healing: 20, qi: 18, clay: 1, ore: 2, plank: 3, brick: 3, coal: 2, iron: 9, glass: 6, gear: 16, bun: 9, feast: 32, obsidian: 8, everice: 12, bone: 4, orb: 40 };

export const canBuy = (p: Pack, o: Offer): boolean => p.gold >= (o.gold ?? 0) && p.gems >= (o.gems ?? 0);
export function buy(p: Pack, o: Offer, stack: number): 'costs' | 'full' | null {
  if (!canBuy(p, o)) return 'costs';
  if (o.item === 'gold') p.gold += o.count;
  else if (count(p, o.item) + o.count > stack) return 'full';
  else give(p, o.item, o.count);
  p.gold -= o.gold ?? 0;
  p.gems -= o.gems ?? 0;
  p.n++;
  return null;
}
/** Sells up to `n`; returns the gold received. */
export function sell(p: Pack, id: ItemId, n: number): number {
  const m = Math.min(n, count(p, id));
  if (m <= 0) return 0;
  const left = count(p, id) - m;
  if (left) p.items[id] = left;
  else delete p.items[id];
  p.gold += m * WORTH[id];
  p.n++;
  return m * WORTH[id];
}
