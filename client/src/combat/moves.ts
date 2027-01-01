import type { HeroId, MoveId } from '@reincarnate/shared';
import type { Effect } from './sound';

/** What happens at a moment of a move. */
export type Happening =
  | { at: number; do: 'sound'; sound: Effect; gain?: number; rate?: number }
  | { at: number; do: 'say'; group: string }
  /** Sword qi leaving the blade; `roll` in degrees. */
  | { at: number; do: 'arc'; roll: number; size?: number }
  | { at: number; do: 'ring'; size: number }
  | { at: number; do: 'burst'; bone: string; count: number; speed?: number }
  | { at: number; do: 'loose'; count: number; big?: number }
  | { at: number; do: 'seal'; size: number; life: number; where: 'ground' | 'bow' }
  | { at: number; do: 'swarm'; gather: number }
  /** Flowers of light open all around. */
  | { at: number; do: 'bloom'; size: number; life: number }
  | { at: number; do: 'shake'; power: number }
  /** Time nearly stops, the way films dwell on a blow. */
  | { at: number; do: 'slow'; speed: number; for: number };

export interface Move {
  kind: 'fight' | 'form' | 'gesture';
  /** Seconds after which the player may walk on or start something else. */
  free: number;
  /** From when to when the weapon is in the hand. */
  armed?: readonly [number, number];
  /** While the bow is drawn, the string follows the right hand. */
  draw?: readonly [number, number];
  /** Quick hands make a sound of their own. */
  swish?: boolean;
  /** Seconds during which the fighter steps forward. */
  lunge?: readonly [number, number];
  events: readonly Happening[];
}

const s = (at: number, sound: Effect, gain?: number, rate?: number): Happening => ({ at, do: 'sound', sound, gain, rate });
const say = (group: string, at = 0.05): Happening => ({ at, do: 'say', group });
const gesture = (free: number, ...events: Happening[]): Move => ({ kind: 'gesture', free, events });

const GESTURES = {
  salute: gesture(2.1, say('salute', 0.35), s(0.33, 'pop', 0.5, 0.7)),
  wave: gesture(1.6, say('hello')),
  cheer: gesture(1.8, say('cheer', 0.15), s(0.22, 'jump'), { at: 0.45, do: 'burst', bone: 'chest', count: 40, speed: 3 }, s(0.42, 'sparkle', 0.8), s(0.66, 'land', 0.4)),
  happy: gesture(2.1, say('pat'), s(0.1, 'sparkle', 0.6), { at: 0.2, do: 'burst', bone: 'head', count: 16, speed: 1.2 }),
  startled: gesture(1.7, say('touch', 0), s(0, 'pop', 0.8), s(0.3, 'land', 0.3)),
  proud: gesture(1.9, say('proud', 0.2), s(0.3, 'sparkle', 0.5, 1.2)),
  giggle: gesture(1.6, say('giggle', 0.1)),
} satisfies Partial<Record<MoveId, Move>>;

export const MOVES: Record<HeroId, Record<MoveId, Move>> = {
  swordswoman: {
    strike1: { kind: 'fight', free: 0.66, armed: [0, 1], lunge: [0.18, 0.36], events: [
      say('strike', 0.16), s(0.18, 'swing'), s(0.24, 'shing', 0.35, 1.1), { at: 0.27, do: 'arc', roll: 78 }, { at: 0.3, do: 'ring', size: 1.1 }, { at: 0.3, do: 'shake', power: 0.35 },
      s(0.48, 'whoosh', 1, 1.2), { at: 0.53, do: 'arc', roll: -62, size: 1.1 }] },
    strike2: { kind: 'fight', free: 0.8, armed: [0, 1.1], lunge: [0.48, 0.66], events: [
      say('strike', 0.1), s(0.15, 'swing', 1, 1.1), { at: 0.22, do: 'arc', roll: 4, size: 1.5 }, s(0.5, 'whoosh', 1, 1.35), say('strike', 0.52), s(0.56, 'shing', 0.5, 1.25),
      { at: 0.58, do: 'burst', bone: 'handR', count: 26, speed: 5 }, { at: 0.58, do: 'arc', roll: 90, size: 0.7 }, { at: 0.6, do: 'shake', power: 0.5 }, { at: 0.6, do: 'slow', speed: 0.12, for: 0.09 }] },
    strike3: { kind: 'fight', free: 1.12, armed: [0, 1.25], events: [
      say('finish', 0.05), s(0.16, 'jump'), s(0.3, 'swing', 1, 0.9), { at: 0.42, do: 'arc', roll: 18, size: 1.5 }, s(0.55, 'swing', 1, 1.15), { at: 0.6, do: 'arc', roll: -18, size: 1.6 },
      { at: 0.5, do: 'slow', speed: 0.35, for: 0.16 }, s(0.84, 'hit', 0.9), { at: 0.86, do: 'ring', size: 3 }, { at: 0.86, do: 'burst', bone: 'hips', count: 34, speed: 4 }, { at: 0.86, do: 'shake', power: 0.9 }] },
    skill: { kind: 'fight', free: 2.5, armed: [0, 2.5], events: [
      say('skill', 0), s(0, 'summon', 0.9), { at: 0.05, do: 'seal', size: 1.9, life: 2.6, where: 'ground' }, { at: 0.1, do: 'swarm', gather: 1.5 },
      s(0.5, 'jump', 1, 0.8), s(0.72, 'swing', 1, 0.8), { at: 0.95, do: 'slow', speed: 0.3, for: 0.28 }, s(1.2, 'swing', 1, 1.1),
      s(1.5, 'hit', 0.8), { at: 1.52, do: 'ring', size: 4.5 }, { at: 1.52, do: 'shake', power: 1 }, { at: 1.52, do: 'burst', bone: 'hips', count: 46, speed: 6 }, s(2.05, 'boom', 0.9), { at: 2.08, do: 'shake', power: 0.8 }] },
    leap: { kind: 'fight', free: 1.65, events: [
      say('leap', 0.3), s(0.4, 'jump'), s(0.86, 'whoosh', 1, 0.9), { at: 0.95, do: 'burst', bone: 'footR', count: 20, speed: 4 }, { at: 1.0, do: 'slow', speed: 0.25, for: 0.2 }, s(1.05, 'hit', 0.9),
      { at: 1.08, do: 'burst', bone: 'footR', count: 30, speed: 6 }, { at: 1.08, do: 'shake', power: 0.6 }, s(1.28, 'swing', 1, 1.2), { at: 1.32, do: 'burst', bone: 'footL', count: 20, speed: 5 }, s(1.5, 'land'), { at: 1.5, do: 'ring', size: 2.2 }] },
    kata: { kind: 'form', free: 4.8, armed: [0, 5], swish: true, events: [say('kata', 0), { at: 2.2, do: 'ring', size: 1.6 }, say('strike', 2.9), { at: 3.8, do: 'ring', size: 1.8 }, say('strike', 4.3)] },
    taichi: { kind: 'form', free: 5.1, swish: true, events: [say('taichi', 0.3), s(0.1, 'summon', 0.35, 0.7), { at: 0.1, do: 'seal', size: 1.5, life: 5.2, where: 'ground' }] },
    ...GESTURES,
  },
  swordsman: {
    strike1: { kind: 'fight', free: 0.66, armed: [0, 1], lunge: [0.18, 0.36], events: [
      say('strike', 0.16), s(0.18, 'swing'), s(0.24, 'shing', 0.35, 1.1), { at: 0.27, do: 'arc', roll: 78 }, { at: 0.3, do: 'ring', size: 1.1 }, { at: 0.3, do: 'shake', power: 0.35 },
      s(0.48, 'whoosh', 1, 1.2), { at: 0.53, do: 'arc', roll: -62, size: 1.1 }] },
    strike2: { kind: 'fight', free: 0.8, armed: [0, 1.1], lunge: [0.48, 0.66], events: [
      say('strike', 0.1), s(0.15, 'swing', 1, 1.1), { at: 0.22, do: 'arc', roll: 4, size: 1.5 }, s(0.5, 'whoosh', 1, 1.35), say('strike', 0.52), s(0.56, 'shing', 0.5, 1.25),
      { at: 0.58, do: 'burst', bone: 'handR', count: 26, speed: 5 }, { at: 0.58, do: 'arc', roll: 90, size: 0.7 }, { at: 0.6, do: 'shake', power: 0.5 }, { at: 0.6, do: 'slow', speed: 0.12, for: 0.09 }] },
    strike3: { kind: 'fight', free: 1.12, armed: [0, 1.25], events: [
      say('finish', 0.05), s(0.16, 'jump'), s(0.3, 'swing', 1, 0.9), { at: 0.42, do: 'arc', roll: 18, size: 1.5 }, s(0.55, 'swing', 1, 1.15), { at: 0.6, do: 'arc', roll: -18, size: 1.6 },
      { at: 0.5, do: 'slow', speed: 0.35, for: 0.16 }, s(0.84, 'hit', 0.9), { at: 0.86, do: 'ring', size: 3 }, { at: 0.86, do: 'burst', bone: 'hips', count: 34, speed: 4 }, { at: 0.86, do: 'shake', power: 0.9 }] },
    /** Iai: everything gathers in one crouch, then three cuts in a single breath. */
    skill: { kind: 'fight', free: 2.6, armed: [0, 2.7], lunge: [1.18, 1.36], events: [
      say('skill', 0), s(0, 'summon', 0.9, 0.7), { at: 0.1, do: 'seal', size: 1.9, life: 2.5, where: 'ground' }, { at: 1.0, do: 'slow', speed: 0.4, for: 0.2 }, s(1.16, 'shing', 1, 0.9), s(1.2, 'whoosh', 1, 1.2),
      { at: 1.28, do: 'arc', roll: 6, size: 2.6 }, { at: 1.3, do: 'ring', size: 3 }, { at: 1.3, do: 'shake', power: 0.7 }, { at: 1.3, do: 'burst', bone: 'handR', count: 36, speed: 6 }, { at: 1.31, do: 'slow', speed: 0.1, for: 0.12 },
      s(1.6, 'swing', 1, 1.1), { at: 1.68, do: 'arc', roll: -66, size: 2.2 }, s(1.98, 'swing', 1, 0.75), { at: 2.1, do: 'arc', roll: 88, size: 3 }, s(2.1, 'hit'), { at: 2.12, do: 'ring', size: 5 }, { at: 2.12, do: 'shake', power: 1 }, { at: 2.12, do: 'burst', bone: 'hips', count: 46, speed: 6 }, s(2.2, 'boom', 0.9)] },
    leap: { kind: 'fight', free: 1.65, events: [
      say('leap', 0.3), s(0.4, 'jump'), s(0.86, 'whoosh', 1, 0.9), { at: 0.95, do: 'burst', bone: 'footR', count: 20, speed: 4 }, { at: 1.0, do: 'slow', speed: 0.25, for: 0.2 }, s(1.05, 'hit', 0.9),
      { at: 1.08, do: 'burst', bone: 'footR', count: 30, speed: 6 }, { at: 1.08, do: 'shake', power: 0.6 }, s(1.28, 'swing', 1, 1.2), { at: 1.32, do: 'burst', bone: 'footL', count: 20, speed: 5 }, s(1.5, 'land'), { at: 1.5, do: 'ring', size: 2.2 }] },
    kata: { kind: 'form', free: 4.8, armed: [0, 5], swish: true, events: [say('kata', 0), { at: 2.2, do: 'ring', size: 1.6 }, say('strike', 2.9), { at: 3.8, do: 'ring', size: 1.8 }, say('strike', 4.3)] },
    taichi: { kind: 'form', free: 5.1, swish: true, events: [say('taichi', 0.3), s(0.1, 'summon', 0.35, 0.7), { at: 0.1, do: 'seal', size: 1.5, life: 5.2, where: 'ground' }] },
    ...GESTURES,
  },
  archer: {
    strike1: { kind: 'fight', free: 0.62, armed: [0, 0.9], draw: [0.03, 0.37], events: [
      s(0.02, 'draw', 0.9, 1.3), say('strike', 0.3), s(0.37, 'release'), s(0.39, 'arrow'), { at: 0.37, do: 'loose', count: 1 }, { at: 0.38, do: 'shake', power: 0.25 }, s(0.72, 'hit', 0.35)] },
    strike2: { kind: 'fight', free: 0.7, armed: [0, 1], draw: [0.03, 0.41], events: [
      s(0.05, 'draw', 0.9, 1.3), say('strike', 0.35), s(0.41, 'release'), s(0.43, 'arrow', 1, 1.15), { at: 0.41, do: 'loose', count: 3 }, { at: 0.42, do: 'ring', size: 1.4 }, { at: 0.42, do: 'shake', power: 0.35 }, s(0.84, 'hit', 0.45)] },
    strike3: { kind: 'fight', free: 1.6, armed: [0, 1.85], events: [
      say('finish', 0.2), s(0.5, 'jump'), s(0.6, 'swing', 1, 0.9), { at: 0.85, do: 'slow', speed: 0.3, for: 0.2 }, s(0.88, 'release', 1, 1.1), s(0.92, 'arrow', 1, 1.2), { at: 0.9, do: 'loose', count: 5 },
      s(1.3, 'land'), { at: 1.3, do: 'ring', size: 2.6 }, { at: 1.3, do: 'burst', bone: 'hips', count: 30, speed: 4 }, { at: 1.3, do: 'shake', power: 0.6 }, s(1.36, 'hit', 0.5)] },
    skill: { kind: 'fight', free: 2.9, armed: [0.2, 3.1], draw: [0.95, 2.02], events: [
      say('skill', 0.15), s(0.05, 'summon'), { at: 0.1, do: 'seal', size: 1.7, life: 2.7, where: 'ground' }, { at: 1.0, do: 'seal', size: 0.85, life: 1.5, where: 'bow' }, s(0.95, 'draw', 1, 0.8), s(1.45, 'draw', 0.8, 1),
      s(2.0, 'release', 1.1, 0.8), s(2.02, 'arrow', 1, 0.75), { at: 2.02, do: 'loose', count: 9, big: 2.4 }, { at: 2.03, do: 'slow', speed: 0.12, for: 0.14 }, { at: 2.03, do: 'shake', power: 1 }, { at: 2.04, do: 'burst', bone: 'handL', count: 50, speed: 7 }, s(2.4, 'boom')] },
    leap: { kind: 'fight', free: 1.9, swish: true, events: [
      say('leap', 0.25), { at: 0.45, do: 'ring', size: 1.5 }, { at: 0.85, do: 'burst', bone: 'handR', count: 24, speed: 4 }, { at: 1.2, do: 'burst', bone: 'handL', count: 24, speed: 4 }, s(1.2, 'hit', 0.5), { at: 1.2, do: 'ring', size: 2 }, { at: 1.2, do: 'shake', power: 0.4 }] },
    kata: { kind: 'form', free: 5.2, swish: true, events: [say('kata', 0), { at: 0.6, do: 'ring', size: 1.4 }, say('strike', 2.5), { at: 2.6, do: 'ring', size: 1.6 }, say('strike', 4.5), { at: 4.6, do: 'ring', size: 1.8 }] },
    taichi: { kind: 'form', free: 5.1, swish: true, events: [say('taichi', 0.3), s(0.1, 'summon', 0.35, 0.7), { at: 0.1, do: 'seal', size: 1.5, life: 5.2, where: 'ground' }] },
    ...GESTURES,
  },
  wanderer: {
    strike1: { kind: 'fight', free: 0.78, armed: [0.02, 0.95], lunge: [0.2, 0.36], events: [
      say('strike', 0.15), s(0.19, 'swing', 1, 0.85), { at: 0.29, do: 'arc', roll: 88, size: 1.3 }, s(0.3, 'hit', 0.5, 1.1), { at: 0.31, do: 'ring', size: 1.5 }, { at: 0.31, do: 'shake', power: 0.45 },
      s(0.48, 'swing', 1, 1.1), { at: 0.57, do: 'arc', roll: -84, size: 1.1 }] },
    strike2: { kind: 'fight', free: 0.88, armed: [0, 1.05], lunge: [0.5, 0.68], events: [
      say('strike', 0.1), s(0.18, 'swing', 1, 0.8), { at: 0.28, do: 'arc', roll: 3, size: 1.6 }, s(0.52, 'whoosh', 1, 1.2), say('strike', 0.54), s(0.61, 'hit', 0.7, 1.25),
      { at: 0.62, do: 'arc', roll: 90, size: 0.8 }, { at: 0.62, do: 'burst', bone: 'handR', count: 26, speed: 5 }, { at: 0.62, do: 'shake', power: 0.5 }, { at: 0.63, do: 'slow', speed: 0.12, for: 0.09 }] },
    strike3: { kind: 'fight', free: 1.2, armed: [0, 1.35], events: [
      say('finish', 0.05), s(0.17, 'jump'), s(0.25, 'swing', 1, 0.9), s(0.45, 'swing', 1, 1.1), { at: 0.56, do: 'slow', speed: 0.3, for: 0.18 }, s(0.66, 'swing', 1, 0.7),
      s(0.73, 'hit'), { at: 0.74, do: 'ring', size: 3.2 }, { at: 0.74, do: 'ring', size: 1.8 }, { at: 0.74, do: 'bloom', size: 1.6, life: 1.1 }, { at: 0.74, do: 'burst', bone: 'handR', count: 36, speed: 4.5 }, { at: 0.74, do: 'shake', power: 1 }] },
    skill: { kind: 'fight', free: 2.7, armed: [0.12, 2.5], events: [
      say('skill', 0), s(0, 'summon', 0.9, 1.1), { at: 0.1, do: 'seal', size: 1.9, life: 2.7, where: 'ground' }, s(0.5, 'swing', 0.8, 0.8), s(0.75, 'swing', 0.9, 0.95), { at: 0.9, do: 'ring', size: 2 }, s(0.98, 'swing', 1, 1.1), s(1.2, 'swing', 1, 1.25),
      { at: 1.58, do: 'slow', speed: 0.3, for: 0.25 }, s(1.66, 'whoosh', 1, 0.7), s(1.78, 'hit'), s(1.82, 'boom', 0.8), { at: 1.8, do: 'ring', size: 5 }, { at: 1.8, do: 'ring', size: 2.6 }, { at: 1.8, do: 'shake', power: 1 },
      { at: 1.8, do: 'burst', bone: 'handR', count: 50, speed: 6 }, { at: 1.82, do: 'bloom', size: 4.2, life: 2.4 }, s(1.95, 'sparkle', 0.9), { at: 2.1, do: 'ring', size: 6 }] },
    leap: { kind: 'fight', free: 1.7, armed: [1.08, 1.75], events: [
      say('leap', 0.2), s(0.22, 'land', 0.8, 0.8), { at: 0.24, do: 'ring', size: 1.1 }, s(0.34, 'jump'), s(0.52, 'whoosh', 1, 0.9), { at: 0.62, do: 'burst', bone: 'footL', count: 30, speed: 6 }, s(0.62, 'hit', 0.9), { at: 0.62, do: 'shake', power: 0.6 },
      { at: 0.64, do: 'slow', speed: 0.25, for: 0.2 }, s(1.08, 'land'), { at: 1.08, do: 'ring', size: 1.8 }, s(1.24, 'swing', 1, 1.1), { at: 1.34, do: 'arc', roll: 84, size: 1.1 }] },
    kata: { kind: 'form', free: 5.3, armed: [0.15, 5.5], events: [
      say('kata', 0), ...[0.5, 0.76, 1.03, 1.3].map((at, i) => s(at, 'swing', 0.7, 0.95 + i * 0.07)), say('strike', 1.6), s(1.62, 'swing'), { at: 1.74, do: 'ring', size: 1.6 }, s(1.75, 'hit', 0.4), s(2.28, 'swing', 1, 0.8), { at: 2.4, do: 'arc', roll: 6, size: 1.3 },
      s(3.0, 'whoosh'), say('strike', 3.35), s(3.38, 'swing', 1, 0.9), { at: 3.5, do: 'ring', size: 2 }, s(3.5, 'hit', 0.5), { at: 3.5, do: 'shake', power: 0.3 }, s(3.9, 'whoosh', 1, 1.3), { at: 4, do: 'burst', bone: 'handR', count: 20, speed: 4 }, s(4.7, 'swing', 0.8, 1.1), { at: 4.86, do: 'bloom', size: 1.5, life: 1.2 }] },
    taichi: { kind: 'form', free: 5.1, armed: [0.3, 5], events: [say('taichi', 0.3), s(0.1, 'summon', 0.35, 0.7), { at: 0.1, do: 'seal', size: 1.5, life: 5.2, where: 'ground' }, { at: 2.4, do: 'bloom', size: 1.8, life: 2.6 }] },
    ...GESTURES,
    startled: gesture(1.7, say('touch', 0), s(0, 'pop', 0.8), s(0.36, 'land', 0.3)),
    // The staff knocks on the ground.
    proud: gesture(1.9, say('proud', 0.2), s(0.34, 'whoosh', 0.5, 1.2), s(0.72, 'stone', 1, 0.8), { at: 0.73, do: 'ring', size: 1 }, s(0.74, 'sparkle', 0.5, 1.2)),
  },
  priestess: {
    strike1: { kind: 'fight', free: 0.78, armed: [0.02, 0.95], lunge: [0.2, 0.36], events: [
      say('strike', 0.15), s(0.19, 'swing', 1, 0.85), { at: 0.29, do: 'arc', roll: 88, size: 1.3 }, s(0.3, 'hit', 0.5, 1.1), { at: 0.31, do: 'ring', size: 1.5 }, { at: 0.31, do: 'shake', power: 0.45 },
      s(0.48, 'swing', 1, 1.1), { at: 0.57, do: 'arc', roll: -84, size: 1.1 }] },
    strike2: { kind: 'fight', free: 0.88, armed: [0, 1.05], lunge: [0.5, 0.68], events: [
      say('strike', 0.1), s(0.18, 'swing', 1, 0.8), { at: 0.28, do: 'arc', roll: 3, size: 1.6 }, s(0.52, 'whoosh', 1, 1.2), say('strike', 0.54), s(0.61, 'hit', 0.7, 1.25),
      { at: 0.62, do: 'arc', roll: 90, size: 0.8 }, { at: 0.62, do: 'burst', bone: 'handR', count: 26, speed: 5 }, { at: 0.62, do: 'shake', power: 0.5 }, { at: 0.63, do: 'slow', speed: 0.12, for: 0.09 }] },
    strike3: { kind: 'fight', free: 1.2, armed: [0, 1.35], events: [
      say('finish', 0.05), s(0.17, 'jump'), s(0.25, 'swing', 1, 0.9), s(0.45, 'swing', 1, 1.1), { at: 0.56, do: 'slow', speed: 0.3, for: 0.18 }, s(0.66, 'swing', 1, 0.7),
      s(0.73, 'hit'), { at: 0.74, do: 'ring', size: 3.2 }, { at: 0.74, do: 'ring', size: 1.8 }, { at: 0.74, do: 'bloom', size: 1.6, life: 1.1 }, { at: 0.74, do: 'burst', bone: 'handR', count: 36, speed: 4.5 }, { at: 0.74, do: 'shake', power: 1 }] },
    skill: { kind: 'fight', free: 2.7, armed: [0.12, 2.5], events: [
      say('skill', 0), s(0, 'summon', 0.9, 1.1), { at: 0.1, do: 'seal', size: 1.9, life: 2.7, where: 'ground' }, s(0.5, 'swing', 0.8, 0.8), s(0.75, 'swing', 0.9, 0.95), { at: 0.9, do: 'ring', size: 2 }, s(0.98, 'swing', 1, 1.1), s(1.2, 'swing', 1, 1.25),
      { at: 1.58, do: 'slow', speed: 0.3, for: 0.25 }, s(1.66, 'whoosh', 1, 0.7), s(1.78, 'hit'), s(1.82, 'boom', 0.8), { at: 1.8, do: 'ring', size: 5 }, { at: 1.8, do: 'ring', size: 2.6 }, { at: 1.8, do: 'shake', power: 1 },
      { at: 1.8, do: 'burst', bone: 'handR', count: 50, speed: 6 }, { at: 1.82, do: 'bloom', size: 4.2, life: 2.4 }, s(1.95, 'sparkle', 0.9), { at: 2.1, do: 'ring', size: 6 }] },
    leap: { kind: 'fight', free: 1.7, armed: [1.08, 1.75], events: [
      say('leap', 0.2), s(0.22, 'land', 0.8, 0.8), { at: 0.24, do: 'ring', size: 1.1 }, s(0.34, 'jump'), s(0.52, 'whoosh', 1, 0.9), { at: 0.62, do: 'burst', bone: 'footL', count: 30, speed: 6 }, s(0.62, 'hit', 0.9), { at: 0.62, do: 'shake', power: 0.6 },
      { at: 0.64, do: 'slow', speed: 0.25, for: 0.2 }, s(1.08, 'land'), { at: 1.08, do: 'ring', size: 1.8 }, s(1.24, 'swing', 1, 1.1), { at: 1.34, do: 'arc', roll: 84, size: 1.1 }] },
    kata: { kind: 'form', free: 5.3, armed: [0.15, 5.5], events: [
      say('kata', 0), ...[0.5, 0.76, 1.03, 1.3].map((at, i) => s(at, 'swing', 0.7, 0.95 + i * 0.07)), say('strike', 1.6), s(1.62, 'swing'), { at: 1.74, do: 'ring', size: 1.6 }, s(1.75, 'hit', 0.4), s(2.28, 'swing', 1, 0.8), { at: 2.4, do: 'arc', roll: 6, size: 1.3 },
      s(3.0, 'whoosh'), say('strike', 3.35), s(3.38, 'swing', 1, 0.9), { at: 3.5, do: 'ring', size: 2 }, s(3.5, 'hit', 0.5), { at: 3.5, do: 'shake', power: 0.3 }, s(3.9, 'whoosh', 1, 1.3), { at: 4, do: 'burst', bone: 'handR', count: 20, speed: 4 }, s(4.7, 'swing', 0.8, 1.1), { at: 4.86, do: 'bloom', size: 1.5, life: 1.2 }] },
    taichi: { kind: 'form', free: 5.1, armed: [0.3, 5], events: [say('taichi', 0.3), s(0.1, 'summon', 0.35, 0.7), { at: 0.1, do: 'seal', size: 1.5, life: 5.2, where: 'ground' }, { at: 2.4, do: 'bloom', size: 1.8, life: 2.6 }] },
    ...GESTURES,
    startled: gesture(1.7, say('touch', 0), s(0, 'pop', 0.8), s(0.36, 'land', 0.3)),
    // The staff knocks on the ground.
    proud: gesture(1.9, say('proud', 0.2), s(0.34, 'whoosh', 0.5, 1.2), s(0.72, 'stone', 1, 0.8), { at: 0.73, do: 'ring', size: 1 }, s(0.74, 'sparkle', 0.5, 1.2)),
  },
};

/** What pressing attack does after which move. */
export const COMBO: Partial<Record<MoveId, MoveId>> = { strike1: 'strike2', strike2: 'strike3' };
/** Seconds before the great move can be used again. */
export const SKILL_REST = 8;
