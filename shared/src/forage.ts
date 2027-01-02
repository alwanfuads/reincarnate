import { CHUNK, WATER_Y, WORLD_SEED } from './constants';
import type { ItemId, ToolId } from './craft';
import { propKey, propsNear, small } from './homes';
import { createRng } from './math';
import { hash2 } from './noise';
import { Kind, PROP_STRIDE } from './props';
import { sakuraWeight } from './sanctuary';
import { biomeAt, heightAt, pathDistance, pondShore, slopeAt, newBiome } from './terrain';

/** Something to pick up by hand. */
export interface Find { key: string; item: ItemId; n: number; x: number; y: number; z: number; turn: number; size: number }

const biome = newBiome();
const cache = new Map<string, readonly Find[]>();

/**
 * What lies around in a chunk: fallen branches under trees, loose stones beside rocks and along the water,
 * lingzhi and mushrooms in the shade of trunks, dry grass in the open. The same for everybody.
 */
export function findsIn(cx: number, cz: number): readonly Find[] {
  const key = `${cx},${cz}`;
  const have = cache.get(key);
  if (have) return have;
  if (cache.size > 60) cache.clear();
  const list: Find[] = [];
  const props = propsNear(cx, cz);
  const rng = createRng(Math.floor(hash2(cx, cz, WORLD_SEED + 500) * 2 ** 32));
  const put = (item: ItemId, n: number, x: number, z: number, size: number) => {
    const turn = rng() * Math.PI * 2;
    if (sakuraWeight(x, z) > 0.3 || pathDistance(x, z) < 1.3 || pondShore(x, z) < 1.02 || Math.hypot(x - 2, z + 7) < 3) return;
    const y = heightAt(x, z);
    if (y < WATER_Y + 0.15 || slopeAt(x, z) > 0.7) return;
    for (let k = 0; k < props.length; k += PROP_STRIDE) {
      const r = props[k + 6]! >= Kind.rock ? props[k + 3]! : 0.35 * props[k + 3]!;
      if (Math.hypot(props[k]! - x, props[k + 2]! - z) < r + 0.1) return;
    }
    list.push({ key: `p${propKey(x, z)}`, item, n, x, y, z, turn, size });
  };
  for (let k = 0; k < props.length; k += PROP_STRIDE) {
    const [x, z, s, kind] = [props[k]!, props[k + 2]!, props[k + 3]!, props[k + 6]!];
    const [a, d, roll, size] = [rng() * 6.283, rng(), rng(), rng()];
    const at = (r: number): [number, number] => [x + Math.cos(a) * r, z + Math.sin(a) * r];
    if (kind === Kind.rock) {
      if (s > 0.35 && roll < 0.4) put('stone', 1 + Math.round(size), ...at(s + 0.35 + d * 0.9), 0.8 + size * 0.5);
    } else if (!small(props, k) && kind !== Kind.bamboo) {
      if (roll < 0.34) put('wood', 1 + Math.round(size), ...at(1 + d * 2.2), 0.8 + size * 0.5);
      else if (roll < 0.43) put('herb', 1, ...at(0.45 * s + 0.15 + d * 0.3), 0.85 + size * 0.4);
      else if (roll < 0.56) put('mushroom', 1 + Math.round(size), ...at(0.5 * s + 0.3 + d * 0.8), 0.8 + size * 0.4);
    }
  }
  for (let i = 0; i < 9; i++) {
    const [x, z, roll, size] = [(cx + rng()) * CHUNK, (cz + rng()) * CHUNK, rng(), rng()];
    const b = biomeAt(x, z, biome);
    const damp = heightAt(x, z) < WATER_Y + 1.1;
    if (damp) put(roll < 0.6 ? 'clay' : 'stone', 1 + Math.round(size) + (roll < 0.6 ? 1 : 0), x, z, 0.7 + size * 0.5);
    else if (b.desert + b.alpine + b.demon + b.ice < 0.3 && roll < 0.75) put('straw', 1 + Math.round(size), x, z, 0.85 + size * 0.35);
    else put('stone', 1, x, z, 0.7 + size * 0.5);
  }
  cache.set(key, list);
  return list;
}

/** A tree or rock that can be worked on. */
export interface Source { key: string; work: 'chop' | 'mine' | 'pluck'; tool: ToolId | null; item: ItemId; n: number; blows: number; x: number; y: number; z: number; radius: number; kind: number; scale: number; falls: boolean;
  /** What else the blow brings to light. */
  extra?: { item: ItemId; n: number } }

/** Some rocks carry iron, always the same ones. */
const vein = (x: number, z: number): number => hash2(Math.round(x * 20), Math.round(z * 20), WORLD_SEED + 77);

/** What a packed prop gives. Null for shrubs and pebbles. `plucked` says its fruit is already taken. */
export function sourceOf(p: Float32Array, k: number, plucked: boolean): Source | null {
  if (small(p, k)) return null;
  const [x, y, z, scale, kind] = [p[k]!, p[k + 1]!, p[k + 2]!, p[k + 3]!, p[k + 6]!];
  const at = { key: propKey(x, z), x, y, z, kind, scale };
  const glass = p[k + 5]! < 2.5;
  if (kind === Kind.shard) return { ...at, y: y + scale * 0.5, work: 'mine', tool: 'pick', item: glass ? 'obsidian' : 'everice', n: glass ? 2 + Math.round(scale) : 1, blows: glass ? 5 : 4, radius: scale * 0.85, falls: scale < 1.9 };
  if (kind === Kind.block) return { ...at, y: y + scale * 0.35, work: 'mine', tool: 'pick', item: 'everice', n: 2 + Math.round(scale), blows: 6, radius: scale * 0.6, falls: true };
  if (kind > Kind.rock) return null;
  if (kind === Kind.rock) return { ...at, work: 'mine', tool: 'pick', item: 'stone', n: Math.round(3 + Math.min(3, scale) * 3), blows: 4, radius: scale * 0.9, falls: scale < 1.1,
    ...(vein(x, z) < 0.45 ? { extra: { item: 'ore' as const, n: 1 + Math.round(Math.min(2, scale)) } } : null) };
  if (kind === Kind.peach && !plucked) return { ...at, work: 'pluck', tool: null, item: 'peach', n: 3, blows: 1, radius: 0.35 * scale, falls: false };
  if (kind === Kind.bamboo) return { ...at, work: 'chop', tool: 'axe', item: 'bamboo', n: 6, blows: 3, radius: 0.9 * scale, falls: true };
  return { ...at, work: 'chop', tool: 'axe', item: 'wood', n: Math.round(5 + scale * 4), blows: 4, radius: 0.35 * scale, falls: true };
}
