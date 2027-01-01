import {
  DEFAULT_PORT, Msg, PROTOCOL, Prediction, ROOM, decodeSelf, encodeInputs, quantize, type BiomeName, type HeroId, type InputCommand,
  type MotionWorld, type PlayerState,
} from '@reincarnate/shared';
import type { WorldState } from '@reincarnate/shared/state';
import type { Room } from '@colyseus/sdk';

/** `solo`: no server. `lost`: was online, the connection is being restored. */
export type NetStatus = 'solo' | 'connecting' | 'online' | 'lost';
export interface Identity { name: string; hero: HeroId }

/** `off` builds a game without multiplayer, for hosts that forbid connections. */
const configured = import.meta.env.VITE_SERVER_URL as string | undefined;
const SERVER = configured === 'off' ? null
  : configured || (import.meta.env.DEV ? `${location.protocol}//${location.hostname}:${DEFAULT_PORT}` : location.origin);
/** Commands per message: 30 messages a second. */
const BATCH = 2;
const RETRY_MS = [3000, 6000, 12000, 30000];

/** The link to the shared world. The game goes on alone whenever there is none. */
export class Connection {
  status: NetStatus = 'solo';
  onStatus: (status: NetStatus) => void = () => {};
  /** A new state of everybody has arrived. */
  onState: (state: WorldState, self: string) => void = () => {};
  onClosed: () => void = () => {};
  /** Beaten in a fight; the server has taken the player elsewhere. */
  onBeaten: () => void = () => {};
  /** The server and this client speak different versions. */
  outdated = false;
  private room: Room<unknown, WorldState> | null = null;
  private readonly prediction = new Prediction();
  private batch: InputCommand[] = [];
  private answer: ReturnType<typeof decodeSelf> = null;
  /** Counts attempts, so late results of an abandoned one are ignored. */
  private turn = 0;
  private tries = 0;
  private timer = 0;

  static get available(): boolean { return SERVER !== null; }

  get corrections(): number { return this.prediction.corrections; }
  get waiting(): number { return this.prediction.waiting; }

  /** Joins the world at the player's place. Keeps trying in the background. */
  async join(who: Identity, place: () => { x: number; z: number }): Promise<void> {
    if (!SERVER) return;
    const turn = ++this.turn;
    clearTimeout(this.timer);
    this.set('connecting');
    try {
      // Loaded on demand: a game without a server never needs it.
      const [{ Client }, { WorldState }] = await Promise.all([import('@colyseus/sdk'), import('@reincarnate/shared/state')]);
      if (turn !== this.turn) return;
      const { x, z } = place();
      const room = await new Client(SERVER).joinOrCreate(ROOM, { protocol: PROTOCOL, ...who, x, z }, WorldState) as Room<unknown, WorldState>;
      if (turn !== this.turn) {
        void room.leave();
        return;
      }
      this.tries = 0;
      this.attach(room, () => void this.join(who, place));
    } catch (e) {
      if (turn !== this.turn) return;
      this.set('solo');
      this.outdated = (e as { code?: number }).code === 426;
      if (this.outdated) return;
      this.timer = window.setTimeout(() => void this.join(who, place), RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)]);
    }
  }

  private attach(room: Room<unknown, WorldState>, again: () => void): void {
    const turn = this.turn;
    this.room = room;
    room.reconnection.maxEnqueuedMessages = 0;
    room.onMessage(Msg.self, (data: Uint8Array) => {
      // Only the newest answer matters; the next tick applies it.
      if (turn === this.turn) this.answer = decodeSelf(data) ?? this.answer;
    });
    room.onMessage(Msg.duel, () => {
      if (turn !== this.turn) return;
      // Asks for the new place, like after a journey.
      this.restart();
      this.onBeaten();
    });
    room.onStateChange((state) => {
      if (turn === this.turn) this.onState(state, room.sessionId);
    });
    room.onDrop(() => {
      if (turn === this.turn) this.set('lost');
    });
    room.onReconnect(() => {
      if (turn !== this.turn) return;
      this.restart();
      this.set('online');
    });
    room.onError((code, message) => console.warn('Room error', code, message));
    room.onLeave(() => {
      if (turn !== this.turn) return;
      this.close();
      this.timer = window.setTimeout(again, RETRY_MS[0]);
    });
    this.restart();
    this.set('online');
  }

  /** Discards what is under way and asks the server where the player is, or to be taken elsewhere. */
  private restart(place?: BiomeName): void {
    this.prediction.restart();
    this.batch.length = 0;
    this.answer = null;
    this.room?.send(Msg.go, { epoch: this.prediction.epoch, place });
  }

  leave(): void {
    this.turn++;
    clearTimeout(this.timer);
    const { room } = this;
    this.close();
    void room?.leave();
  }

  private close(): void {
    this.room = null;
    this.answer = null;
    this.batch.length = 0;
    this.set('solo');
    this.onClosed();
  }

  /** Shows a move to everybody else. */
  act(index: number): void {
    if (this.status === 'online') this.room?.send(Msg.act, index);
  }

  /** Opens or closes the player for fights. */
  duel(on: boolean): void {
    if (this.status === 'online') this.room?.send(Msg.duel, on);
  }

  travel(place: BiomeName): void {
    if (this.status === 'online') this.restart(place);
  }

  /** Rounds the command like the wire does. Call before simulating it. */
  prepare(cmd: InputCommand): void {
    quantize(cmd);
  }

  /** Call after simulating a command. */
  sent(cmd: InputCommand, s: PlayerState): void {
    if (this.status !== 'online' || !this.prediction.synced) return;
    this.prediction.record(cmd, s);
    this.batch.push({ ...cmd });
    if (this.batch.length < BATCH) return;
    this.room!.sendBytes(Msg.input, encodeInputs(this.prediction.epoch, this.prediction.seq - this.batch.length + 1, this.batch));
    this.batch.length = 0;
  }

  /** Applies the server's latest answer. Returns what happened to `s`. */
  reconcile(s: PlayerState, world: MotionWorld): 'start' | 'fixed' | null {
    const { answer } = this;
    if (!answer) return null;
    this.answer = null;
    const r = this.prediction.confirm(answer, s, world);
    return r === 'start' || r === 'fixed' ? r : null;
  }

  private set(status: NetStatus): void {
    if (status === this.status) return;
    this.status = status;
    this.onStatus(status);
  }
}
