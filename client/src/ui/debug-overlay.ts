import type { WebGLRenderer } from 'three';

interface ChromeMemory {
  usedJSHeapSize: number;
}

/** Measured frame statistics, refreshed twice a second. */
export class DebugOverlay {
  private frames = 0;
  private time = 0;
  private worst = 0;

  constructor(private readonly el: HTMLElement, private readonly renderer: WebGLRenderer) {}

  get visible(): boolean {
    return !this.el.hidden;
  }

  setVisible(on: boolean): void {
    this.el.hidden = !on;
    this.frames = this.time = this.worst = 0;
  }

  /** `cpuMs` is script time only; the browser does not expose GPU time reliably. */
  update(dt: number, cpuMs: number, scale: number, x: number, y: number, z: number): void {
    if (this.el.hidden) return;
    this.frames++;
    this.time += dt;
    this.worst = Math.max(this.worst, dt);
    if (this.time < 0.5) return;
    const { render, memory } = this.renderer.info;
    const heap = (performance as Performance & { memory?: ChromeMemory }).memory;
    const c = this.renderer.domElement;
    this.el.textContent = [
      `FPS    ${(this.frames / this.time).toFixed(0)}  (max ${(this.worst * 1000).toFixed(0)} ms)`,
      `CPU    ${cpuMs.toFixed(1)} ms`,
      `Draw   ${render.calls}`,
      `Tri    ${render.triangles.toLocaleString('en')}`,
      `Geo/Tex ${memory.geometries}/${memory.textures}`,
      `Res    ${c.width}x${c.height} (${Math.round(scale * 100)}%)`,
      `Heap   ${heap ? `${(heap.usedJSHeapSize / 1048576).toFixed(0)} MB` : 'n/a'}`,
      `Pos    ${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`,
      'Ping   offline',
    ].join('\n');
    this.frames = this.time = this.worst = 0;
  }
}
