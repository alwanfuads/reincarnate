import { count, spend, type ItemId, type Pack } from './craft';
import { rankOf } from './growth';

/** Weapons and armour somebody can forge. Every hero fights with the weapon they know; what is forged is its blade, tip or core. */
export const GEAR = ['ironblade', 'obsidianblade', 'iceblade', 'ironmail', 'obsidianmail', 'icemail'] as const;
export type GearId = (typeof GEAR)[number];
export type Slot = 'weapon' | 'armor';
/** `wear`: blows it still stands. `level`: how often it was enchanted. */
export interface Made { wear: number; level: number }
export type Wardrobe = Partial<Record<GearId, Made>>;
/** `power`: share of damage added, or kept away. `lasts`: blows from new to broken. */
export const FORGED: Readonly<Record<GearId, { slot: Slot; power: number; lasts: number }>> = {
  ironblade: { slot: 'weapon', power: 0.35, lasts: 140 }, obsidianblade: { slot: 'weapon', power: 0.75, lasts: 200 }, iceblade: { slot: 'weapon', power: 1.2, lasts: 300 },
  ironmail: { slot: 'armor', power: 0.16, lasts: 70 }, obsidianmail: { slot: 'armor', power: 0.28, lasts: 110 }, icemail: { slot: 'armor', power: 0.38, lasts: 160 },
};
export const isGear = (v: unknown): v is GearId => GEAR.includes(v as GearId);

export const MAX_ENCHANT = 5;
/** Orbs for the next level, and for making something whole again. */
export const orbsFor = (level: number): number => 2 * (level + 1);
export const REPAIR: Readonly<Partial<Record<ItemId, number>>> = { orb: 1 };

const worn = (p: Pack, slot: Slot): [GearId, Made] | null => {
  const id = p[slot];
  const g = id && p.gear[id];
  return id && g ? [id, g] : null;
};
/** How hard somebody hits. Broken things are no better than what one started with. */
export function strength(p: Pack): number {
  const own = 1 + (rankOf(p.exp).level - 1) * 0.09;
  const w = worn(p, 'weapon');
  return own * (w && w[1].wear > 0 ? 1 + FORGED[w[0]].power + w[1].level * 0.14 : 1);
}
/** The share of a blow that armour keeps away. */
export function guard(p: Pack): number {
  const a = worn(p, 'armor');
  return a && a[1].wear > 0 ? Math.min(0.7, FORGED[a[0]].power + a[1].level * 0.045) : 0;
}
/** A blow given or taken. True when this one broke it. */
export function wearDown(p: Pack, slot: Slot): boolean {
  const g = worn(p, slot)?.[1];
  if (!g || g.wear <= 0) return false;
  g.wear--;
  if (g.wear > 0) return false;
  p.n++;
  return true;
}
export function equip(p: Pack, id: GearId): void {
  if (!p.gear[id]) return;
  const { slot } = FORGED[id];
  p[slot] = p[slot] === id ? null : id;
  p.n++;
}
export const canRepair = (p: Pack, id: GearId): boolean => (p.gear[id]?.wear ?? Infinity) < FORGED[id].lasts && count(p, 'orb') >= REPAIR.orb!;
export function repair(p: Pack, id: GearId): boolean {
  if (!canRepair(p, id) || !spend(p, REPAIR)) return false;
  p.gear[id]!.wear = FORGED[id].lasts;
  return true;
}
export const canEnchant = (p: Pack, id: GearId): boolean => {
  const g = p.gear[id];
  return g !== undefined && g.level < MAX_ENCHANT && count(p, 'orb') >= orbsFor(g.level);
};
/** Enchanting also makes it whole. */
export function enchant(p: Pack, id: GearId): boolean {
  if (!canEnchant(p, id)) return false;
  const g = p.gear[id]!;
  if (!spend(p, { orb: orbsFor(g.level) })) return false;
  g.level++;
  g.wear = FORGED[id].lasts;
  return true;
}
/** From storage or the network. */
export function readGear(v: unknown): Wardrobe {
  const out: Wardrobe = {};
  if (typeof v !== 'object' || v === null) return out;
  for (const id of GEAR) {
    const g = (v as Record<string, { wear?: unknown; level?: unknown } | undefined>)[id];
    if (typeof g !== 'object' || g === null || !Number.isFinite(g.wear) || !Number.isFinite(g.level)) continue;
    out[id] = { wear: Math.max(0, Math.min(FORGED[id].lasts, Math.floor(g.wear as number))), level: Math.max(0, Math.min(MAX_ENCHANT, Math.floor(g.level as number))) };
  }
  return out;
}
