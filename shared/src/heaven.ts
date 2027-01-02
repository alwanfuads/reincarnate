import { WORLD_SEED } from './constants';
import { clamp, lerp, smoothstep } from './math';
import { hash2 } from './noise';

/**
 * Hour and weather come from the real clock alone: the same for everybody, on every server and for those who play by themselves.
 * Nobody can choose or skip them. `clock` is real time in seconds since 1970.
 */
/** The world runs ten times as fast as ours: a day takes 2 hours and 24 minutes. */
export const HASTE = 10;
export const DAY_LENGTH = (24 * 3600) / HASTE;
/** 0 is midnight, 0.25 sunrise, 0.5 noon. */
export const hourAt = (clock: number): number => (((clock / DAY_LENGTH) % 1) + 1) % 1;
/** True from dusk to dawn, when the dead walk. */
export const isNight = (hour: number): boolean => hour < 0.225 || hour > 0.775;

/** Seconds one kind of weather lasts: two hours and a half of the world's. */
const SPELL = 900;
const CHANGE = 150;
type Weather = { /** Share of the sky that is covered. */ cloud: number; /** 0..1 */ rain: number };
function spell(i: number): Weather {
  const roll = hash2(i, 17, WORLD_SEED + 700);
  const more = hash2(i, 31, WORLD_SEED + 701);
  if (roll < 0.5) return { cloud: 0.16 + more * 0.22, rain: 0 };
  if (roll < 0.78) return { cloud: 0.55 + more * 0.3, rain: 0 };
  return { cloud: 0.96 + more * 0.04, rain: 0.45 + more * 0.55 };
}
/** Weather drawn by lot for every spell, flowing from one into the next. */
export function weatherAt(clock: number): Weather {
  const i = Math.floor(clock / SPELL);
  const [a, b] = [spell(i), spell(i + 1)];
  const t = smoothstep(SPELL - CHANGE, SPELL, clock - i * SPELL);
  return { cloud: clamp(lerp(a.cloud, b.cloud, t), 0, 1), rain: lerp(a.rain, b.rain, t) };
}
