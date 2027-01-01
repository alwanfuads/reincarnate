import type { MoveId } from './moves';
import type { HeroId } from './net';

/** Fights between players who both agreed to them. Strength is a percentage here, so levels give no advantage. */
interface Blow { /** Seconds until it lands. */ at: number; hurt: number; reach: number; /** Half the angle it covers, in radians. */ wide: number }
const near = (at: number, hurt: number, reach = 2.9, wide = 1.1): Blow => ({ at, hurt, reach, wide });
const shot = (at: number, hurt: number, wide = 0.16): Blow => ({ at, hurt, reach: 20, wide });
const BLOWS: Record<HeroId, Partial<Record<MoveId, Blow>>> = {
  swordswoman: { strike1: near(0.3, 8), strike2: near(0.58, 9), strike3: near(0.86, 13, 3.4, 3.2), leap: near(1.08, 12), skill: near(1.6, 32, 6.5, 3.2) },
  swordsman: { strike1: near(0.3, 8), strike2: near(0.58, 9), strike3: near(0.86, 13, 3.4, 3.2), leap: near(1.08, 12), skill: near(1.3, 32, 6.5, 1.5) },
  archer: { strike1: shot(0.45, 8), strike2: shot(0.5, 9, 0.24), strike3: shot(0.98, 13, 0.3), leap: near(1.2, 11), skill: shot(2.1, 32, 0.34) },
  wanderer: { strike1: near(0.31, 8, 3.2), strike2: near(0.62, 9, 3.2), strike3: near(0.74, 13, 3.6, 3.2), leap: near(0.62, 12), skill: near(1.8, 32, 6, 3.2) },
  priestess: { strike1: near(0.31, 8, 3.2), strike2: near(0.62, 9, 3.2), strike3: near(0.74, 13, 3.6, 3.2), leap: near(0.62, 12), skill: near(1.8, 32, 6, 3.2) },
};
export const blowOf = (hero: HeroId, move: MoveId): Blow | undefined => BLOWS[hero][move];

interface Spot { x: number; y: number; z: number; yaw: number }
export function hits(b: Blow, from: Spot, to: Spot): boolean {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const d = Math.hypot(dx, dz);
  if (d > b.reach || Math.abs(to.y - from.y) > 2.2) return false;
  // Point-blank there is no missing.
  const turn = Math.atan2(dx, dz) - from.yaw;
  return d < 0.7 || Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < b.wide + Math.asin(Math.min(1, 0.45 / d));
}
/** Whoever was in a fight cannot hide from it for this long, in milliseconds. */
export const DUEL_HOLD = 10_000;
/** Percent per second that return once a fight is over. */
export const DUEL_REST = 2.5;
