import { Room, ServerError, type Client } from '@colyseus/core';
import {
  DAY_LENGTH, DUEL_HOLD, DUEL_REST, FIXED_DT, HERO_IDS, MAX_PLAYERS, MODES, MOVE_IDS, Msg, PATCH_MS, PROTOCOL, TICK_RATE, VIEWS, WORLD_RADIUS, arrival, blowOf, cleanName, createPlayerState, decodeInputs, dominantBiome,
  encodeSelf, hits, isClear, isHeroId, isPlace, isResting, packAct, seatNear, stepPlayer, type GoMessage, type HeroId, type InputCommand, type JoinOptions, type MoveId, type PlayerState,
} from '@reincarnate/shared';
import { Physics } from '@reincarnate/shared/physics';
import { Traveller, WorldState } from '@reincarnate/shared/state';

/** Commands that may pile up before the oldest are thrown away. */
const MAX_QUEUE = 90;
/** A player can catch up this many ticks after a hiccup, and never run faster than that on average. */
const MAX_CREDIT = 45;
/** Tolerates clocks that run slightly fast. */
const CREDIT_RATE = TICK_RATE * 1.02;
/** After this long without input the server lets go of the controls. */
const IDLE_MS = 400;
const RECONNECT_SECONDS = 20;
const TRAVEL_MS = 1000;
/** No move is over faster than this. */
const ACT_MS = 250;
const NEUTRAL: InputCommand = { moveX: 0, moveY: 0, viewYaw: 0, sprint: false, jump: false };

interface Seat {
  body: PlayerState;
  queue: InputCommand[];
  /** Number of the last command in the queue, and of the last one simulated. */
  queued: number;
  done: number;
  epoch: number;
  credit: number;
  lastInput: number;
  lastTravel: number;
  lastAct: number;
  /** Strength with fractions, and when somebody last fought. */
  hp: number;
  fought: number;
  lastSkill: number;
  changed: boolean;
}

/** The great move rests as long here as it does in the game, give or take the delay of a message. */
const SKILL_MS = 7500;

/** One shared world. The server simulates everybody; clients only send what they press. */
export class WorldRoom extends Room<{ state: WorldState }> {
  override maxClients = MAX_PLAYERS;
  override maxMessagesPerSecond = 80;
  private physics!: Physics;
  private readonly seats = new Map<string, Seat>();
  private readonly opened = Date.now();
  /** Milliseconds spent in the slowest recent step, for the health report. */
  static slowest = 0;

  override async onCreate(o: { permanent?: boolean } = {}): Promise<void> {
    // Clients cannot ask for this to any effect: their rooms simply close when empty.
    this.autoDispose = o.permanent !== true;
    this.physics = await Physics.create(MAX_PLAYERS * 10);
    this.state = new WorldState();
    // Real time decides the hour, so a restarted server continues the same day.
    this.state.clock = (this.opened / 1000) % (DAY_LENGTH * 1000);
    this.patchRate = PATCH_MS;
    this.onMessageBytes(Msg.input, (client: Client, data: unknown) => this.receive(client, data));
    this.onMessage(Msg.go, (client: Client, m: GoMessage) => this.go(client, m));
    this.onMessage(Msg.act, (client: Client, m: unknown) => this.act(client, m));
    this.onMessage(Msg.duel, (client: Client, m: unknown) => this.duel(client, m));
    this.setTimestep((ms) => this.step(ms), 1000 / 30);
  }

  override onAuth(_client: Client, o: Partial<JoinOptions> | undefined): boolean {
    if (o?.protocol !== PROTOCOL) throw new ServerError(426, 'outdated');
    return true;
  }

  override onJoin(client: Client, o: Partial<JoinOptions> = {}): void {
    const p = new Traveller();
    p.name = cleanName(o.name) || `Pengelana ${100 + Math.floor(Math.random() * 900)}`;
    p.hero = isHeroId(o.hero) ? o.hero : HERO_IDS[0];
    p.act = 0;
    p.here = true;
    p.duel = false;
    p.hp = 100;
    const fine = typeof o.x === 'number' && typeof o.z === 'number' && Math.hypot(o.x, o.z) < WORLD_RADIUS;
    const body = this.standing(...(fine ? [o.x!, o.z!] as [number, number] : arrival('valley')));
    this.seats.set(client.sessionId, {
      body, queue: [], queued: 0, done: 0, epoch: 0, credit: 10, lastInput: Date.now(), lastTravel: 0, lastAct: 0, hp: 100, fought: 0, lastSkill: 0, changed: true,
    });
    this.show(p, body);
    this.state.players.set(client.sessionId, p);
  }

  override async onDrop(client: Client): Promise<void> {
    const p = this.state.players.get(client.sessionId);
    if (p) p.here = false;
    // Rejects when the time is up; Colyseus then calls onLeave.
    await this.allowReconnection(client, RECONNECT_SECONDS).catch(() => {});
  }

  override onReconnect(client: Client): void {
    const p = this.state.players.get(client.sessionId);
    if (p) p.here = true;
  }

  override onLeave(client: Client): void {
    this.seats.delete(client.sessionId);
    this.state.players.delete(client.sessionId);
  }

  private receive(client: Client, data: unknown): void {
    const seat = this.seats.get(client.sessionId);
    const m = decodeInputs(data);
    if (!seat || !m || m.epoch !== seat.epoch) return;
    m.list.forEach((cmd, i) => {
      const seq = m.first + i;
      // A gap means commands were lost with the connection. A huge one is nonsense.
      if (seq <= seat.queued || seq > seat.queued + 36000) return;
      if (seat.queue.length === 0) seat.done = seq - 1;
      seat.queue.push(cmd);
      seat.queued = seq;
    });
    if (seat.queue.length > MAX_QUEUE) {
      seat.queue.splice(0, seat.queue.length - MAX_QUEUE);
      seat.done = seat.queued - MAX_QUEUE;
    }
    seat.lastInput = Date.now();
  }

  /** Opens or closes somebody for fights. Nobody slips away in the middle of one. */
  private duel(client: Client, m: unknown): void {
    const seat = this.seats.get(client.sessionId);
    const p = this.state.players.get(client.sessionId);
    if (!seat || !p || typeof m !== 'boolean' || (!m && Date.now() - seat.fought < DUEL_HOLD)) return;
    p.duel = m;
  }

  /** Blows that are on their way: the server alone decides whom they reach. */
  private readonly blows: { from: string; at: number; move: MoveId }[] = [];
  private land(now: number): void {
    for (let i = this.blows.length - 1; i >= 0; i--) {
      const { from, at, move } = this.blows[i]!;
      if (at > now) continue;
      this.blows.splice(i, 1);
      const [a, me] = [this.seats.get(from), this.state.players.get(from)];
      const blow = me && blowOf(me.hero as HeroId, move);
      if (!a || !blow || !me.duel) continue;
      for (const [id, seat] of this.seats) {
        const p = this.state.players.get(id);
        if (id === from || !p?.duel || !p.here || !hits(blow, a.body, seat.body)) continue;
        a.fought = seat.fought = now;
        seat.hp -= blow.hurt;
        if (seat.hp > 0) continue;
        // Beaten: they wake up at the gate of the region, unhurt and out of the fight.
        seat.hp = 100;
        seat.fought = 0;
        p.duel = false;
        seat.epoch = (seat.epoch + 1) & 0xffff;
        seat.queue.length = 0;
        seat.done = seat.queued;
        seat.body = this.standing(...arrival(dominantBiome(seat.body.x, seat.body.z)), id);
        this.show(p, seat.body);
        seat.changed = true;
        this.clients.getById(id)?.send(Msg.duel, seat.epoch);
      }
    }
  }

  /** The server passes moves on, at a human pace, and lets blows land on whoever is open to them. */
  private act(client: Client, m: unknown): void {
    const seat = this.seats.get(client.sessionId);
    const p = this.state.players.get(client.sessionId);
    if (!seat || !p || seat.body.mode !== 'ground' || !Number.isInteger(m) || (m as number) < 0 || (m as number) >= MOVE_IDS.length) return;
    const now = Date.now();
    if (now - seat.lastAct < ACT_MS) return;
    seat.lastAct = now;
    p.act = packAct(m as number, p.act);
    const move = MOVE_IDS[m as number]!;
    const blow = p.duel ? blowOf(p.hero as HeroId, move) : undefined;
    if (!blow || (move === 'skill' && now - seat.lastSkill < SKILL_MS)) return;
    if (move === 'skill') seat.lastSkill = now;
    this.blows.push({ from: client.sessionId, at: now + blow.at * 1000, move });
  }

  private go(client: Client, m: GoMessage): void {
    const seat = this.seats.get(client.sessionId);
    if (!seat || typeof m !== 'object' || m === null || !Number.isInteger(m.epoch)) return;
    seat.epoch = m.epoch & 0xffff;
    seat.queue.length = 0;
    seat.done = seat.queued;
    const now = Date.now();
    if (isPlace(m.place) && now - seat.lastTravel > TRAVEL_MS) {
      seat.lastTravel = now;
      seat.body = this.standing(...arrival(m.place), client.sessionId);
      // Composed places are entered facing into the picture.
      const view = VIEWS[m.place];
      if (view !== undefined) seat.body.yaw = view + Math.PI;
      const p = this.state.players.get(client.sessionId);
      if (p) this.show(p, seat.body);
    }
    seat.changed = true;
  }

  /** A new body at this spot, or beside it when somebody already stands there. */
  private standing(x: number, z: number, self = ''): PlayerState {
    let spot: [number, number] = [x, z];
    for (let i = 0; i < 60; i++) {
      const r = i ? 1.2 + i * 0.12 : 0;
      const [px, pz] = [x + Math.cos(i * 2.4) * r, z + Math.sin(i * 2.4) * r];
      let free = i === 0 || isClear(px, pz, 0.6);
      for (const [id, s] of this.seats) if (id !== self && Math.hypot(s.body.x - px, s.body.z - pz) < 1.3) free = false;
      if (!free) continue;
      spot = [px, pz];
      break;
    }
    return createPlayerState(...spot, this.physics);
  }

  private step(ms: number): void {
    const t0 = performance.now();
    const now = Date.now();
    this.state.now = now - this.opened;
    for (const client of this.clients) {
      const seat = this.seats.get(client.sessionId);
      if (seat) this.advance(client, seat, ms, now);
    }
    // Somebody whose connection dropped still falls, lands and floats.
    for (const [id, seat] of this.seats) if (!this.clients.getById(id)) this.advance(null, seat, ms, now);
    this.land(now);
    for (const [id, seat] of this.seats) {
      if (now - seat.fought > DUEL_HOLD) seat.hp = Math.min(100, seat.hp + (ms / 1000) * DUEL_REST);
      const p = this.state.players.get(id);
      if (p) p.hp = Math.max(1, Math.round(seat.hp));
    }
    WorldRoom.slowest = Math.max(WorldRoom.slowest * 0.995, performance.now() - t0);
  }

  private advance(client: Client | null, seat: Seat, ms: number, now: number): void {
    const { body } = seat;
    seat.credit = Math.min(MAX_CREDIT, seat.credit + (ms / 1000) * CREDIT_RATE);
    let steps = 0;
    while (seat.credit >= 1 && seat.queue.length > 0) {
      const cmd = seat.queue.shift()!;
      if (cmd.use && body.mode === 'ground' && this.taken(body)) cmd.use = false;
      stepPlayer(body, cmd, this.physics, FIXED_DT);
      seat.done++;
      seat.credit--;
      steps++;
    }
    if (seat.queue.length === 0 && now - seat.lastInput > IDLE_MS && !isResting(body)) {
      for (let n = Math.min(4, Math.floor(seat.credit)); n > 0; n--) {
        stepPlayer(body, NEUTRAL, this.physics, FIXED_DT);
        seat.credit--;
        steps++;
      }
    }
    if (steps > 0) {
      const p = client ? this.state.players.get(client.sessionId) : undefined;
      if (p) this.show(p, body);
      seat.changed = true;
    }
    if (seat.changed && client) {
      client.sendBytes(Msg.self, encodeSelf(seat.epoch, seat.done, body));
      seat.changed = false;
    }
  }

  private show(p: Traveller, b: PlayerState): void {
    p.x = b.x;
    p.y = b.y;
    p.z = b.z;
    p.yaw = b.yaw;
    p.mode = MODES.indexOf(b.mode);
    p.lean = b.mode === 'climb' || b.mode === 'sit' ? b.ny : 0;
  }

  /** One stool, one person. */
  private taken(b: PlayerState): boolean {
    const stool = seatNear(b.x, b.y, b.z);
    if (!stool) return false;
    for (const s of this.seats.values()) if (s.body !== b && s.body.mode === 'sit' && Math.hypot(s.body.x - stool.x, s.body.z - stool.z) < 0.3) return true;
    return false;
  }
}
