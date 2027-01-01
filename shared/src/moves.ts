/** Fighting moves and gestures, in the order used on the wire. */
export const MOVE_IDS = [
  'strike1', 'strike2', 'strike3', 'skill', 'leap', 'kata', 'taichi',
  'salute', 'wave', 'cheer', 'happy', 'startled', 'proud', 'giggle',
] as const;
export type MoveId = (typeof MOVE_IDS)[number];

const TURNS = 16;
/** One byte for the latest move: which one, and a count that changes when the same move comes again. */
export const packAct = (index: number, last: number): number => index + 1 + (((last >> 4) + 1) % TURNS) * 16;
export const actOf = (packed: number): MoveId | undefined => MOVE_IDS[(packed & 15) - 1];
