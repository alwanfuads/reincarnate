// Paints the whole world for the map that opens from the mini map. Run it again after the land has changed.
//   node --experimental-transform-types --import ./tools/resolve.mjs tools/world-map.ts   ->  client/public/map.webp
import sharp from 'sharp';
import { MAP_PX, buildMap } from '../client/src/world/map-tile.ts';

/** Pieces from the middle to the edge; WORLD in client/src/ui/world-map.ts is this in metres. */
const N = 27;
const side = N * 2 * MAP_PX;
const all = Buffer.alloc(side * side * 4);
for (let j = 0; j < N * 2; j++) for (let i = 0; i < N * 2; i++) {
  const px = buildMap(i - N, j - N);
  for (let y = 0; y < MAP_PX; y++) all.set(px.subarray(y * MAP_PX * 4, (y + 1) * MAP_PX * 4), ((j * MAP_PX + y) * side + i * MAP_PX) * 4);
}
const out = await sharp(all, { raw: { width: side, height: side, channels: 4 } }).removeAlpha().webp({ quality: 78, effort: 6 }).toFile(new URL('../client/public/map.webp', import.meta.url).pathname);
console.log(`${side} x ${side}, ${Math.round(out.size / 1024)} KB`);
