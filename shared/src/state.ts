import { schema, t, type SchemaType } from '@colyseus/schema';

/** What everybody may know about a player. */
export const Traveller = schema({
  name: t.string(),
  hero: t.string(),
  x: t.float32(),
  y: t.float32(),
  z: t.float32(),
  yaw: t.float32(),
  /** Index into MODES. */
  mode: t.uint8(),
  /** Vertical part of the wall normal while climbing; progress of a sip while seated. */
  lean: t.float32(),
  /** Latest move, as written by `packAct`; 0 before the first. */
  act: t.uint8(),
  /** Open to fights with others who are; their names turn red. */
  duel: t.boolean(),
  /** Strength left in fights, in percent. */
  hp: t.uint8(),
  /** False while the connection is being restored. */
  here: t.boolean(),
}, 'Traveller');
export type Traveller = SchemaType<typeof Traveller>;

export const WorldState = schema({
  /** Real time in seconds since 1970 when the room opened; drives sun and weather. */
  clock: t.float64(),
  /** Milliseconds since the room opened. */
  now: t.uint32(),
  players: t.map(Traveller),
}, 'WorldState');
export type WorldState = SchemaType<typeof WorldState>;
