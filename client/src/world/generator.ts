import { chunkProps } from '@reincarnate/shared';
import { buildCover, changeCover, type Changes } from './cover';
import type { GenJob } from './gen.worker';
import { buildMap } from './map-tile';
import { buildPetals } from './petal-map';
import { buildTile, type TileData } from './tile';

const MAX_IN_FLIGHT = 6;

/** Runs world generation in a worker, or in small main-thread slices if workers fail. */
export class Generator {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, { job: GenJob; done: (r: never) => void }>();
  private readonly fallback: GenJob[] = [];

  constructor() {
    try {
      this.worker = new Worker(new URL('./gen.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<{ id: number; result: never }>) => this.finish(e.data.id, e.data.result);
      this.worker.onerror = () => this.dropWorker();
    } catch {
      this.worker = null;
    }
  }

  get busy(): boolean {
    return this.pending.size >= MAX_IN_FLIGHT;
  }

  tile(size: number, ix: number, iz: number, done: (t: TileData) => void): void {
    this.run({ id: this.nextId++, type: 'tile', size, ix, iz }, done);
  }

  props(cx: number, cz: number, done: (p: Float32Array) => void): void {
    this.run({ id: this.nextId++, type: 'props', cx, cz }, done);
  }

  /** Heights and covers of one chunk, for the baked light. */
  cover(cx: number, cz: number, done: (c: Float32Array) => void): void {
    this.run({ id: this.nextId++, type: 'cover', cx, cz }, done);
  }

  /** Tells the baked light what players have felled and built. */
  change(changes: Changes): void {
    changeCover(changes);
    this.worker?.postMessage({ type: 'changes', changes });
  }

  map(cx: number, cz: number, done: (p: Uint8ClampedArray) => void): void {
    this.run({ id: this.nextId++, type: 'map', cx, cz }, done);
  }

  petals(done: (p: Uint8Array) => void): void {
    this.run({ id: this.nextId++, type: 'petals' }, done);
  }

  /** Call once per frame; only does work when no worker is available. */
  update(): void {
    const start = performance.now();
    while (this.fallback.length > 0 && performance.now() - start < 4) {
      const job = this.fallback.shift()!;
      const result = job.type === 'tile' ? buildTile(job.size, job.ix, job.iz) : job.type === 'petals' ? buildPetals() : job.type === 'map' ? buildMap(job.cx, job.cz) : job.type === 'props' ? chunkProps(job.cx, job.cz) : buildCover(job.cx, job.cz);
      this.finish(job.id, result as never);
    }
  }

  private run<T>(job: GenJob, done: (r: T) => void): void {
    this.pending.set(job.id, { job, done: done as (r: never) => void });
    if (this.worker) this.worker.postMessage(job);
    else this.fallback.push(job);
  }

  private finish(id: number, result: never): void {
    const p = this.pending.get(id);
    this.pending.delete(id);
    p?.done(result);
  }

  private dropWorker(): void {
    if (!this.worker) return;
    console.warn('World worker unavailable; generating on the main thread.');
    this.worker.terminate();
    this.worker = null;
    for (const { job } of this.pending.values()) this.fallback.push(job);
  }
}
