import { chunkProps } from '@reincarnate/shared';
import { buildCover, changeCover, type Changes } from './cover';
import { buildMap } from './map-tile';
import { buildPetals } from './petal-map';
import { buildTile } from './tile';

export type GenJob =
  | { id: number; type: 'tile'; size: number; ix: number; iz: number }
  | { id: number; type: 'props' | 'cover' | 'map'; cx: number; cz: number }
  | { id: number; type: 'petals' };

addEventListener('message', (e: MessageEvent<GenJob | { type: 'changes'; changes: Changes }>) => {
  const job = e.data;
  if (job.type === 'changes') {
    changeCover(job.changes);
    return;
  }
  const post = (result: unknown, transfer: Transferable[]) =>
    (self as unknown as Worker).postMessage({ id: job.id, result }, transfer);
  if (job.type === 'tile') {
    const t = buildTile(job.size, job.ix, job.iz);
    post(t, [t.position.buffer, t.normal.buffer, t.color.buffer, t.morph.buffer] as ArrayBuffer[]);
  } else if (job.type === 'petals') {
    const p = buildPetals();
    post(p, [p.buffer as ArrayBuffer]);
  } else {
    const p = job.type === 'props' ? chunkProps(job.cx, job.cz) : job.type === 'map' ? buildMap(job.cx, job.cz) : buildCover(job.cx, job.cz);
    post(p, [p.buffer as ArrayBuffer]);
  }
});
