import { clamp, lerp, lerpAngle, type MoveMode } from '@reincarnate/shared';

export interface Sample { t: number; x: number; y: number; z: number; yaw: number; mode: MoveMode; lean: number }

/** Faster than anybody can fall or glide: a jump in position, not a movement (metres per second). */
const LEAP = 90;
/** How long to keep moving when updates stop arriving, in milliseconds. */
const COAST = 120;

/** Recent positions of another player, read back slightly in the past so movement stays smooth. */
export class Track {
  readonly now: Sample & { vx: number; vy: number; vz: number };
  private readonly list: Sample[] = [];

  constructor(first: Sample) {
    this.list.push({ ...first });
    this.now = { ...first, vx: 0, vy: 0, vz: 0 };
  }

  push(s: Sample): void {
    const last = this.list[this.list.length - 1]!;
    if (s.t <= last.t) return;
    this.list.push({ ...s });
    if (this.list.length > 30) this.list.shift();
  }

  /** Updates `now` to server time `t` in milliseconds. */
  read(t: number): void {
    const { list, now } = this;
    while (list.length > 2 && list[1]!.t <= t) list.shift();
    const a = list[0]!;
    const b = list[1] ?? a;
    const span = b.t - a.t;
    const gap = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (span <= 0 || gap > (LEAP * span) / 1000) {
      const s = t >= b.t ? b : a;
      Object.assign(now, s, { vx: 0, vy: 0, vz: 0 });
      return;
    }
    const k = clamp((Math.min(t, b.t + COAST) - a.t) / span, 0, 1 + COAST / span);
    now.t = t;
    now.x = lerp(a.x, b.x, k);
    now.y = lerp(a.y, b.y, k);
    now.z = lerp(a.z, b.z, k);
    now.yaw = lerpAngle(a.yaw, b.yaw, Math.min(1, k));
    now.lean = lerp(a.lean, b.lean, Math.min(1, k));
    now.mode = k < 1 ? a.mode : b.mode;
    const moving = t <= b.t + COAST ? 1000 / span : 0;
    now.vx = (b.x - a.x) * moving;
    now.vy = (b.y - a.y) * moving;
    now.vz = (b.z - a.z) * moving;
  }
}

/** Estimates the server's clock from arrival times; the quickest message tells the most. */
export class ServerClock {
  private offset = Infinity;

  note(server: number, local: number): void {
    const o = local - server;
    // Drifts up slowly, so a route that became slower is noticed too.
    this.offset = this.offset === Infinity || o < this.offset ? o : this.offset + Math.min(o - this.offset, 200) * 0.02;
  }

  at(local: number): number { return local - this.offset; }
  reset(): void { this.offset = Infinity; }
}
