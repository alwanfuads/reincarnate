import { WORLD_RADIUS, cleanName, isHeroId, type HeroId } from '@reincarnate/shared';

/** What is remembered of a player between visits. */
export interface Journey { name: string; hero: HeroId; x: number; z: number; yaw: number }

/** Checks a journey from storage or the network. Null when it makes no sense. */
export function readJourney(v: unknown): Journey | null {
  if (typeof v !== 'object' || v === null) return null;
  const { name, hero, x, z, yaw } = v as Record<string, unknown>;
  if (!isHeroId(hero)) return null;
  if (![x, z, yaw].every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  if (Math.hypot(x as number, z as number) >= WORLD_RADIUS) return null;
  return { name: cleanName(name), hero, x: x as number, z: z as number, yaw: yaw as number };
}

/** Worth writing again: somebody standing still costs no requests. */
export function changed(a: Journey | null, b: Journey): boolean {
  return !a || a.name !== b.name || a.hero !== b.hero || Math.hypot(a.x - b.x, a.z - b.z) > 1;
}

/** Text as JSON, or null when it is none. */
export function parse(text: string | null): unknown {
  try {
    return text === null ? null : JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
