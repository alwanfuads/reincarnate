import { FIXED_DT } from './constants';
import { stepPlayer, type InputCommand, type MotionWorld, type PlayerState } from './movement';
import type { decodeSelf } from './net';

interface Step { cmd: InputCommand; x: number; y: number; z: number; vx: number; vy: number; vz: number; mode: string; stamina: number }

/** Allowed differences before the server's version wins: metres, metres per second, stamina points. */
const NEAR = 0.04;
const PACE = 0.4;
const STAMINA = 1.5;
/** Five seconds of commands. */
const MAX_WAITING = 300;

/**
 * Remembers commands the server has not confirmed yet. When its answer disagrees with what was
 * predicted, the player is put back there and the newer commands are played again.
 */
export class Prediction {
  epoch = 0;
  /** Number of the newest command. */
  seq = 0;
  /** False until the server has confirmed the current epoch. */
  synced = false;
  corrections = 0;
  private steps: Step[] = [];

  /** Forgets everything; the next state from the server is taken as it is. */
  restart(): void {
    this.epoch = (this.epoch + 1) & 0xffff;
    this.synced = false;
    this.steps.length = 0;
  }

  record(cmd: InputCommand, s: PlayerState): void {
    this.seq++;
    this.steps.push({ cmd: { ...cmd }, x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, mode: s.mode, stamina: s.stamina });
    // A silent server must not let this grow without end; its next answer then starts over.
    if (this.steps.length > MAX_WAITING) this.synced = false;
  }

  get waiting(): number { return this.steps.length; }

  /** Applies an answer. Returns 'start' for the first one of an epoch, 'fixed' when `s` was corrected. */
  confirm(answer: NonNullable<ReturnType<typeof decodeSelf>>, s: PlayerState, world: MotionWorld): 'start' | 'fixed' | 'same' | 'old' {
    if (answer.epoch !== this.epoch) return 'old';
    const { state, seq } = answer;
    if (!this.synced) {
      this.synced = true;
      this.seq = seq;
      this.steps.length = 0;
      Object.assign(s, state);
      return 'start';
    }
    const first = this.seq - this.steps.length + 1;
    // Keep the confirmed step: an idle server may still move the player without new commands.
    const at = this.steps[seq - first];
    if (!at) return 'old';
    this.steps.splice(0, seq - first);
    const same = at.mode === state.mode && Math.hypot(at.x - state.x, at.y - state.y, at.z - state.z) < NEAR
      && Math.hypot(at.vx - state.vx, at.vy - state.vy, at.vz - state.vz) < PACE && Math.abs(at.stamina - state.stamina) < STAMINA;
    if (same) return 'same';
    this.corrections++;
    Object.assign(s, state);
    const keep = (p: Step) => { p.x = s.x; p.y = s.y; p.z = s.z; p.vx = s.vx; p.vy = s.vy; p.vz = s.vz; p.mode = s.mode; p.stamina = s.stamina; };
    keep(at);
    for (const p of this.steps.slice(1)) {
      stepPlayer(s, p.cmd, world, FIXED_DT);
      keep(p);
    }
    return 'fixed';
  }
}
