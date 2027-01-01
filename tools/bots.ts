/**
 * Fills a running server with wandering players, to measure load and to have company while testing.
 *   npx tsx tools/bots.ts [count] [server address] [x] [z]
 */
import { Client, type Room } from '@colyseus/sdk';
import { HERO_IDS, FIXED_DT, Msg, PROTOCOL, Prediction, ROOM, createPlayerState, decodeSelf, encodeInputs, quantize, stepPlayer, type InputCommand } from '../shared/src/index';
import { Physics } from '../shared/src/physics';
import { WorldState } from '../shared/src/state';

const [count = '8', url = 'http://localhost:2567', x0 = '0', z0 = '0'] = process.argv.slice(2);
const NAMES = ['Mei', 'Lin', 'Bao', 'Xia', 'Ren', 'Tao', 'Yun', 'Jin', 'Shu', 'Kai', 'Lan', 'Wei'];
const world = await Physics.create(400);
let bytes = 0;

const bots = await Promise.all(Array.from({ length: Number(count) }, async (_, i) => {
  const room: Room<unknown, WorldState> = await new Client(url).joinOrCreate(ROOM, { protocol: PROTOCOL, name: `${NAMES[i % NAMES.length]} ${i + 1}`, hero: HERO_IDS[i % HERO_IDS.length]!, x: Number(x0), z: Number(z0) }, WorldState);
  const guess = new Prediction();
  const body = createPlayerState(Number(x0), Number(z0), world);
  const { ws } = room.connection.transport as unknown as { ws: WebSocket };
  if (i === 0) ws.addEventListener('message', (e) => (bytes += (e.data as ArrayBuffer).byteLength));
  room.onMessage(Msg.self, (d: Uint8Array) => { const m = decodeSelf(d); if (m) guess.confirm(m, body, world); });
  guess.restart();
  room.send(Msg.go, { epoch: guess.epoch });
  return { room, guess, body, batch: [] as InputCommand[], n: i * 97 };
}));
console.log(`${bots.length} bots joined`);

const t0 = performance.now();
let done = 0;
setInterval(() => {
  for (; done < ((performance.now() - t0) * 60) / 1000; done++) for (const b of bots) {
    if (!b.guess.synced) continue;
    const t = b.n++ / 60;
    // Circles of changing size, with pauses, sprints, jumps and glides.
    const cmd: InputCommand = { moveX: 0, moveY: Math.sin(t * 0.23) > -0.6 ? 1 : 0, viewYaw: t * 0.35, sprint: Math.sin(t * 0.4) > 0.5, jump: t % 7 < 0.1 || (t % 21 > 0.45 && t % 21 < 0.55) };
    quantize(cmd);
    stepPlayer(b.body, cmd, world, FIXED_DT);
    b.guess.record(cmd, b.body);
    b.batch.push(cmd);
    if (b.batch.length < 2) continue;
    b.room.sendBytes(Msg.input, encodeInputs(b.guess.epoch, b.guess.seq - 1, b.batch));
    b.batch = [];
  }
}, 8);
setInterval(async () => {
  const health = await fetch(`${url}/health`).then((r) => r.text(), () => 'unreachable');
  console.log(`received per player ${(bytes / 5 / 1024).toFixed(1)} KB/s, corrections ${bots.reduce((n, b) => n + b.guess.corrections, 0)}, ${health}`);
  bytes = 0;
}, 5000);
