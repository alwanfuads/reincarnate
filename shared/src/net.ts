import { REEF, geo } from './lands';
import { FLOATS } from './movement';
import { PLAYER, WATER_Y } from './constants';
import type { InputCommand, MoveMode, PlayerState } from './movement';
import { isClear } from './props';
import { OVERLOOK } from './river-valley';
import { SAKURA } from './sanctuary';
import { heightAt, slopeAt, type BiomeName } from './terrain';

/** Everything client and server must agree on. Raise when a message changes its meaning. */
export const PROTOCOL = 16;
export const ROOM = 'world';
export const DEFAULT_PORT = 2567;
export const MAX_PLAYERS = 24;
/** Milliseconds between state updates from the server. */
export const PATCH_MS = 50;
export const NAME_LENGTH = 16;
/** One in-game day, in seconds. */
export const DAY_LENGTH = 24 * 60;
export const HERO_IDS = ['swordswoman', 'swordsman', 'archer', 'wanderer', 'priestess'] as const;
export type HeroId = (typeof HERO_IDS)[number];
export const isHeroId = (v: unknown): v is HeroId => HERO_IDS.includes(v as HeroId);

/** Message names. `input` and `self` are binary, `go` is plain data, `act` an index into MOVE_IDS, `duel` whether one is open to fights. */
export const Msg = { input: 'i', self: 's', go: 'g', act: 'a', duel: 'd' } as const;

export interface JoinOptions { protocol: number; name: string; hero: string; x: number; z: number }
/** Starts a new epoch: inputs from before it no longer count. Without `place` it only asks for the current state. */
export interface GoMessage { epoch: number; place?: string }

export const PLACES: Record<BiomeName, readonly [x: number, z: number]> = {
  valley: [2, -7], sakura: [SAKURA.x + 9, SAKURA.z - 79], river: [SAKURA.x - OVERLOOK[0], SAKURA.z - OVERLOOK[1]], mountain: [-1200, 237], bamboo: geo(118.9, 29.3), lake: [47, -1404],
  plains: geo(69, 48), taiga: geo(97, 60), desert: geo(57.9, 31.6), demon: [-2950, -1690], ice: [1850, -2130], reef: [REEF.x + 9, REEF.z + 23], savanna: geo(77.9, 18.6), jungle: geo(113.2, -1.2),
};
export const isPlace = (v: unknown): v is BiomeName => typeof v === 'string' && Object.hasOwn(PLACES, v);
/** Places composed like a picture: entered at an exact spot, with the camera at this heading. */
export const VIEWS: Partial<Record<BiomeName, number>> = { valley: -0.04, sakura: -2.967, river: 3.1, demon: -1, ice: 1.9, reef: 3.1 };

/** Where a traveller arrives: the flattest dry, unobstructed point nearby, never a cliff or a trunk. */
export function arrival(name: BiomeName): [number, number] {
  const [x, z] = PLACES[name];
  let best: [number, number] = [x, z];
  if (VIEWS[name] !== undefined) return best;
  let bestSlope = Infinity;
  for (let i = 0; i < 90; i++) {
    const px = x + Math.cos(i * 2.4) * i * 0.7;
    const pz = z + Math.sin(i * 2.4) * i * 0.7;
    // What lies farther out could no longer win.
    if (i * 0.002 >= bestSlope) break;
    if (heightAt(px, pz) < WATER_Y + 0.6 || !isClear(px, pz, 2.5)) continue;
    const slope = slopeAt(px, pz, 3) + i * 0.002;
    if (slope < bestSlope) {
      bestSlope = slope;
      best = [px, pz];
    }
  }
  return best;
}

/** Removes control, bidirectional and invisible characters, and trims the rest to length. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const flat = raw.slice(0, 200).normalize('NFKC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\p{M}{3,}/gu, '').replace(/\s+/g, ' ').trim();
  return [...flat].slice(0, NAME_LENGTH).join('').trim();
}

const TURN = 65536 / (Math.PI * 2);
/** Rounds a command to what fits on the wire, so prediction and server step with identical numbers. */
export function quantize(c: InputCommand): void {
  c.moveX = Math.round(c.moveX * 127) / 127;
  c.moveY = Math.round(c.moveY * 127) / 127;
  c.viewYaw = (Math.round(c.viewYaw * TURN) & 0xffff) / TURN;
}

const INPUT_HEAD = 7;
const INPUT_SIZE = 5;
/** Most commands one message may carry. */
export const MAX_BATCH = 30;

/** epoch u16, first sequence number u32, count u8, then 5 bytes per command. */
export function encodeInputs(epoch: number, first: number, list: readonly InputCommand[]): Uint8Array {
  const out = new Uint8Array(INPUT_HEAD + list.length * INPUT_SIZE);
  const v = new DataView(out.buffer);
  v.setUint16(0, epoch);
  v.setUint32(2, first);
  v.setUint8(6, list.length);
  list.forEach((c, i) => {
    const o = INPUT_HEAD + i * INPUT_SIZE;
    v.setInt8(o, Math.round(c.moveX * 127));
    v.setInt8(o + 1, Math.round(c.moveY * 127));
    v.setUint16(o + 2, Math.round(c.viewYaw * TURN) & 0xffff);
    v.setUint8(o + 4, (c.sprint ? 1 : 0) | (c.jump ? 2 : 0) | (c.use ? 4 : 0));
  });
  return out;
}

/** Null for anything malformed: the bytes come from strangers. */
export function decodeInputs(data: unknown): { epoch: number; first: number; list: InputCommand[] } | null {
  if (!(data instanceof Uint8Array) || data.length < INPUT_HEAD) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const n = v.getUint8(6);
  if (n === 0 || n > MAX_BATCH || data.length !== INPUT_HEAD + n * INPUT_SIZE) return null;
  const list: InputCommand[] = [];
  for (let i = 0; i < n; i++) {
    const o = INPUT_HEAD + i * INPUT_SIZE;
    const flags = v.getUint8(o + 4);
    list.push({
      moveX: Math.max(-127, v.getInt8(o)) / 127, moveY: Math.max(-127, v.getInt8(o + 1)) / 127, viewYaw: v.getUint16(o + 2) / TURN,
      sprint: (flags & 1) !== 0, jump: (flags & 2) !== 0, use: (flags & 4) !== 0,
    });
  }
  return { epoch: v.getUint16(0), first: v.getUint32(2), list };
}

export const MODES: readonly MoveMode[] = ['ground', 'air', 'swim', 'climb', 'glide', 'sit'];
const SELF_SIZE = 8 + FLOATS.length * 4;

/** A player's own full state, and the last command it includes. */
export function encodeSelf(epoch: number, seq: number, s: PlayerState): Uint8Array {
  const out = new Uint8Array(SELF_SIZE);
  const v = new DataView(out.buffer);
  v.setUint16(0, epoch);
  v.setUint32(2, seq);
  v.setUint8(6, MODES.indexOf(s.mode));
  v.setUint8(7, (s.exhausted ? 1 : 0) | (s.jumpHeld ? 2 : 0) | (s.useHeld ? 4 : 0));
  FLOATS.forEach((k, i) => v.setFloat32(8 + i * 4, s[k]));
  return out;
}

export function decodeSelf(data: unknown): { epoch: number; seq: number; state: PlayerState } | null {
  if (!(data instanceof Uint8Array) || data.length !== SELF_SIZE) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const flags = v.getUint8(7);
  const state = { mode: MODES[v.getUint8(6)] ?? 'ground', exhausted: (flags & 1) !== 0, jumpHeld: (flags & 2) !== 0, useHeld: (flags & 4) !== 0 } as PlayerState;
  FLOATS.forEach((k, i) => (state[k] = v.getFloat32(8 + i * 4)));
  return { epoch: v.getUint16(0), seq: v.getUint32(2), state };
}

/** True when nothing would change without input, so an idle player costs no simulation. */
export const isResting = (s: PlayerState): boolean =>
  s.mode === 'climb' || ((s.mode === 'ground' || s.mode === 'swim' || (s.mode === 'sit' && s.ny === 0)) && Math.hypot(s.vx, s.vz) < 0.02 && s.stamina >= PLAYER.maxStamina);
