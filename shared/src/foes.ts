import { hash2 } from './noise';

/** What walks at night. */
export const FOES = ['imp', 'skeleton'] as const;
export type FoeId = (typeof FOES)[number];
export interface FoeKind {
  hp: number; hurt: number; /** What a level adds to both, as a share. */ grow: number;
  speed: number; /** Metres from which it strikes. */ reach: number;
  /** Seconds from raising the arm to the blow, and until the next. */
  windup: number; rest: number;
  exp: number; gold: readonly [number, number];
  /** Chance of an orb. */
  orb: number; bones: number;
  tall: number;
}
export const FOE: Readonly<Record<FoeId, FoeKind>> = {
  imp: { hp: 24, hurt: 6, grow: 0.16, speed: 5, reach: 1.5, windup: 0.42, rest: 1.5, exp: 14, gold: [2, 6], orb: 0.5, bones: 0, tall: 1.15 },
  skeleton: { hp: 46, hurt: 10, grow: 0.16, speed: 3, reach: 2, windup: 0.62, rest: 2, exp: 24, gold: [4, 10], orb: 0.7, bones: 2, tall: 1.75 },
};
export const foeHp = (id: FoeId, level: number): number => Math.round(FOE[id].hp * (1 + (level - 1) * FOE[id].grow));
export const foeHurt = (id: FoeId, level: number): number => FOE[id].hurt * (1 + (level - 1) * FOE[id].grow);
/** How many are about at once: more in the lands of demons and ice, and for those who can stand it. */
export const crowd = (level: number, wild: boolean): number => Math.min(6, 1 + Math.floor((level + 1) / 3) + (wild ? 2 : 0));
/** What is left when one falls; `n` is any number that differs from fall to fall. */
export function spoils(id: FoeId, n: number): { orb: number; bone: number; gold: number } {
  const k = FOE[id];
  return { orb: hash2(n, 1, 800) < k.orb ? 1 : 0, bone: k.bones ? 1 + Math.floor(hash2(n, 2, 800) * k.bones) : 0, gold: Math.round(k.gold[0] + hash2(n, 3, 800) * (k.gold[1] - k.gold[0])) };
}
