// Paints the whole world for the map that opens from the mini map. Run it again after the land has changed.
//   node --experimental-transform-types --import ./tools/resolve.mjs tools/world-map.ts   ->  client/public/map.webp
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import sharp from 'sharp';
import { WORLD } from '@reincarnate/shared';
import { MAP_PX, MAP_SCALE, MAP_SIDE, buildMap } from '../client/src/world/map-tile.ts';

/** Pixels across the finished map, which shows exactly the WORLD of shared/src/constants.ts. */
const WIDTH = 2800;
const [i0, j0] = [Math.floor(WORLD.west / MAP_SIDE), Math.floor(WORLD.north / MAP_SIDE)];
const [cols, rows] = [Math.ceil(WORLD.east / MAP_SIDE) - i0, Math.ceil(WORLD.south / MAP_SIDE) - j0];
const side = cols * MAP_PX;

if (isMainThread) {
  const all = new Uint8Array(new SharedArrayBuffer(side * rows * MAP_PX * 4));
  const count = Math.max(1, Math.min(4, availableParallelism()));
  await Promise.all(Array.from({ length: count }, (_, k) => new Promise((done, fail) => {
    new Worker(new URL(import.meta.url), { workerData: { all, k, count } }).once('message', done).once('error', fail);
  })));
  const out = await sharp(Buffer.from(all), { raw: { width: side, height: rows * MAP_PX, channels: 4 } })
    .extract({ left: WORLD.west / MAP_SCALE - i0 * MAP_PX, top: WORLD.north / MAP_SCALE - j0 * MAP_PX, width: (WORLD.east - WORLD.west) / MAP_SCALE, height: (WORLD.south - WORLD.north) / MAP_SCALE })
    .removeAlpha().resize(WIDTH).webp({ quality: 74, effort: 6 }).toFile(new URL('../client/public/map.webp', import.meta.url).pathname);
  console.log(`${out.width} x ${out.height}, ${Math.round(out.size / 1024)} KB`);
} else {
  const { all, k, count } = workerData as { all: Uint8Array; k: number; count: number };
  for (let j = k; j < rows; j += count) for (let i = 0; i < cols; i++) {
    const px = buildMap(i0 + i, j0 + j);
    for (let y = 0; y < MAP_PX; y++) all.set(px.subarray(y * MAP_PX * 4, (y + 1) * MAP_PX * 4), ((j * MAP_PX + y) * side + i * MAP_PX) * 4);
  }
  parentPort!.postMessage(null);
}
