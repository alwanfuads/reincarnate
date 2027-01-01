import { Client, type Room } from '@colyseus/sdk';
import type { Server } from '@colyseus/core';
import {
  FIXED_DT, Msg, PROTOCOL, Prediction, ROOM, SAKURA, arrival, cleanName, createPlayerState, decodeInputs, decodeSelf, encodeInputs, encodeSelf,
  MOVE_IDS, actOf, packAct, quantize, stepPlayer, type InputCommand, type PlayerState,
} from '@reincarnate/shared';
import { Physics } from '@reincarnate/shared/physics';
import { WorldState } from '@reincarnate/shared/state';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openServer } from '../src/app';

const PORT = 25671;
let server: Server;
let physics: Physics;
beforeAll(async () => {
  physics = await Physics.create();
  server = await openServer(PORT);
});
afterAll(() => server.gracefullyShutdown(false));

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, test: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await wait(10);
  }
};

/** A headless player that predicts exactly like the game does. */
class Bot {
  readonly guess = new Prediction();
  body: PlayerState = createPlayerState(0, 0, physics);
  batch: InputCommand[] = [];
  room!: Room<unknown, WorldState>;
  results: string[] = [];

  async join(name = 'Bot', x = 0, z = 0): Promise<this> {
    this.room = await new Client(`http://localhost:${PORT}`).joinOrCreate(ROOM, { protocol: PROTOCOL, name, hero: 'archer', x, z }, WorldState);
    this.room.onMessage(Msg.self, (data: Uint8Array) => {
      const m = decodeSelf(data);
      if (m) this.results.push(this.guess.confirm(m, this.body, physics));
    });
    this.guess.restart();
    this.room.send(Msg.go, { epoch: this.guess.epoch });
    await until('first state', () => this.guess.synced);
    return this;
  }

  tick(c: Partial<InputCommand>): void {
    const cmd = { moveX: 0, moveY: 0, viewYaw: 0, sprint: false, jump: false, ...c };
    quantize(cmd);
    stepPlayer(this.body, cmd, physics, FIXED_DT);
    this.guess.record(cmd, this.body);
    this.batch.push(cmd);
    if (this.batch.length >= 2) this.flush();
  }

  flush(): void {
    this.room.sendBytes(Msg.input, encodeInputs(this.guess.epoch, this.guess.seq - this.batch.length + 1, this.batch));
    this.batch = [];
  }

  /** Plays in real time. */
  async play(seconds: number, c: (t: number) => Partial<InputCommand>): Promise<void> {
    const t0 = performance.now();
    for (let i = 0; i < seconds * 60; i++) {
      this.tick(c(i / 60));
      const ahead = (i * 1000) / 60 - (performance.now() - t0);
      if (ahead > 4) await wait(ahead);
    }
    await wait(150);
  }

  get seen() { return this.room.state.players.get(this.room.sessionId)!; }
}

describe('messages', () => {
  it('survive the trip', () => {
    const c: InputCommand = { moveX: 0.333, moveY: -0.71, viewYaw: -2.1, sprint: true, jump: false, use: true };
    quantize(c);
    const back = decodeInputs(encodeInputs(7, 99, [c, c]))!;
    expect(back).toMatchObject({ epoch: 7, first: 99 });
    expect(back.list[1]).toEqual(c);
    const s = createPlayerState(3, 4, physics);
    s.mode = 'glide';
    s.exhausted = true;
    const self = decodeSelf(encodeSelf(2, 5, s))!;
    expect(self.state).toMatchObject({ mode: 'glide', exhausted: true, jumpHeld: false });
    expect(self.state.y).toBeCloseTo(s.y, 4);
  });

  it('are refused when malformed', () => {
    expect(decodeInputs('x')).toBeNull();
    expect(decodeInputs(new Uint8Array(3))).toBeNull();
    expect(decodeInputs(new Uint8Array([0, 0, 0, 0, 0, 1, 200, 1, 2]))).toBeNull();
    expect(decodeSelf(new Uint8Array(10))).toBeNull();
  });

  it('carry clean names', () => {
    expect(cleanName('  Yue\u202e \n Lan  ')).toBe('Yue Lan');
    expect(cleanName('a'.repeat(40))).toHaveLength(16);
    expect(cleanName(42)).toBe('');
  });
});

describe('world room', () => {
  it('agrees with prediction while running, jumping and gliding', async () => {
    const bot = await new Bot().join();
    await bot.play(4, (t) => ({ moveY: 1, viewYaw: t * 0.5, sprint: t > 1, jump: (t > 1.5 && t < 1.6) || (t > 2 && t < 2.1) }));
    await until('confirmation', () => Math.hypot(bot.seen.x - bot.body.x, bot.seen.z - bot.body.z) < 0.05);
    expect(Math.hypot(bot.body.x, bot.body.z)).toBeGreaterThan(8);
    expect(bot.guess.corrections).toBeLessThanOrEqual(1);
    await bot.room.leave();
  }, 15000);

  it('shows players to each other, side by side', async () => {
    const [a, b] = [await new Bot().join('Mei'), await new Bot().join('Lin')];
    await until('both visible', () => a.room.state.players.size === 2 && b.room.state.players.size === 2);
    const mei = b.room.state.players.get(a.room.sessionId)!;
    expect(mei).toMatchObject({ name: 'Mei', hero: 'archer', here: true });
    expect(Math.hypot(a.seen.x - b.seen.x, a.seen.z - b.seen.z)).toBeGreaterThan(1);
    const x = mei.x;
    const z = mei.z;
    await a.play(1, () => ({ moveY: 1 }));
    await until('movement seen', () => Math.hypot(mei.x - x, mei.z - z) > 2);
    await a.room.leave();
    await until('departure seen', () => b.room.state.players.size === 1);
    await b.room.leave();
  }, 15000);

  it('does not let a fast clock outrun everybody', async () => {
    const bot = await new Bot().join();
    const [x, z] = [bot.seen.x, bot.seen.z];
    // Ten seconds of walking sent within one second.
    for (let i = 0; i < 600; i++) {
      bot.tick({ moveY: 1 });
      if (i % 30 === 0) await wait(50);
    }
    await wait(300);
    expect(Math.hypot(bot.seen.x - x, bot.seen.z - z)).toBeLessThan(4.2 * 2.8);
    await bot.room.leave();
  }, 15000);

  it('moves travellers and ignores what they sent before', async () => {
    const bot = await new Bot().join();
    bot.guess.restart();
    bot.room.send(Msg.go, { epoch: bot.guess.epoch, place: 'sakura' });
    await until('arrival', () => bot.guess.synced);
    const [x, z] = arrival('sakura');
    expect(Math.hypot(bot.body.x - x, bot.body.z - z)).toBeLessThan(3);
    expect(bot.body.x).toBeGreaterThan(SAKURA.x - 50);
    await bot.room.leave();
  }, 15000);

  it('puts a crowd that arrives at once into one world', async () => {
    const all = await Promise.all(Array.from({ length: 6 }, () => new Bot().join()));
    expect(new Set(all.map((b) => b.room.roomId)).size).toBe(1);
    await Promise.all(all.map((b) => b.room.leave()));
  }, 15000);

  it('stays in agreement over a slow connection', async () => {
    server.simulateLatency(90);
    const bot = await new Bot().join();
    await bot.play(4, (t) => ({ moveY: 1, viewYaw: t * 0.6, sprint: t > 2, jump: t > 1 && t < 1.1 }));
    await until('confirmation', () => Math.hypot(bot.seen.x - bot.body.x, bot.seen.z - bot.body.z) < 0.05);
    expect(bot.guess.corrections).toBeLessThanOrEqual(2);
    await bot.room.leave();
    server.simulateLatency(0);
  }, 20000);

  it('keeps the seat while a lost connection comes back', async () => {
    const [bot, friend] = [await new Bot().join('Yun'), await new Bot().join()];
    bot.room.reconnection.minUptime = 0;
    await bot.play(1, () => ({ moveY: 1 }));
    const { x, z } = bot.body;
    let back = false;
    bot.room.onReconnect(() => (back = true));
    const seat = friend.room.state.players.get(bot.room.sessionId)!;
    bot.room.connection.close(4010, 'test');
    await until('absence seen', () => !seat.here);
    await until('reconnection', () => back, 8000);
    await until('presence seen', () => seat.here);
    bot.guess.restart();
    bot.room.send(Msg.go, { epoch: bot.guess.epoch });
    await until('state', () => bot.guess.synced);
    expect(Math.hypot(bot.body.x - x, bot.body.z - z)).toBeLessThan(1);
    await Promise.all([bot.room.leave(), friend.room.leave()]);
  }, 20000);

  it('passes moves on, but only real ones and not too many', async () => {
    const [bot, friend] = [await new Bot().join('Mei'), await new Bot().join()];
    const seen = () => friend.room.state.players.get(bot.room.sessionId)!.act;
    await until('the other player', () => friend.room.state.players.has(bot.room.sessionId));
    for (const junk of [-1, 99, 1.5, 'strike1', null, { index: 1 }]) bot.room.send(Msg.act, junk);
    await wait(200);
    expect(seen()).toBe(0);
    bot.room.send(Msg.act, MOVE_IDS.indexOf('skill'));
    await until('the move', () => seen() !== 0);
    expect(actOf(seen())).toBe('skill');
    const first = seen();
    // The same move again is news too; a flood is not.
    await wait(300);
    for (let i = 0; i < 5; i++) bot.room.send(Msg.act, MOVE_IDS.indexOf('skill'));
    await until('the repetition', () => seen() !== first);
    await wait(200);
    expect(seen()).toBe(packAct(MOVE_IDS.indexOf('skill'), first));
    await Promise.all([bot.room.leave(), friend.room.leave()]);
  }, 15000);

  it('refuses old clients', async () => {
    await expect(new Client(`http://localhost:${PORT}`).joinOrCreate(ROOM, { protocol: 0 })).rejects.toThrow();
  });

  it('lets blows land only between players who both chose to fight', async () => {
    const a = await new Bot().join('Foe', 0, 0);
    const b = await new Bot().join('Calm', 0, -2);
    let beaten = 0;
    b.room.onMessage(Msg.duel, () => beaten++);
    const hp = () => a.room.state.players.get(b.room.sessionId)?.hp ?? -1;
    await Promise.all([a.play(0.4, () => ({})), b.play(0.4, () => ({}))]);
    a.room.send(Msg.duel, true);
    await until('red name', () => a.seen.duel);
    const shoot = async () => {
      a.room.send(Msg.act, MOVE_IDS.indexOf('strike1'));
      await wait(800);
    };
    await shoot();
    expect(hp()).toBe(100);
    b.room.send(Msg.duel, true);
    await until('both red', () => a.room.state.players.get(b.room.sessionId)!.duel);
    await shoot();
    expect(hp()).toBeLessThan(95);
    expect(a.seen.hp).toBe(100);
    // Nobody slips away in the middle of a fight.
    b.room.send(Msg.duel, false);
    await wait(150);
    expect(a.room.state.players.get(b.room.sessionId)!.duel).toBe(true);
    for (let i = 0; i < 14 && !beaten; i++) await shoot();
    expect(beaten).toBe(1);
    await until('whole again', () => hp() === 100 && !a.room.state.players.get(b.room.sessionId)!.duel);
    await Promise.all([a.room.leave(), b.room.leave()]);
  }, 20000);
});
