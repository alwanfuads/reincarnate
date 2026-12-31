export type QualityName = 'low' | 'medium' | 'high' | 'ultra';

export interface QualityPreset {
  /** Upper bound for the device pixel ratio. */
  pixelRatio: number;
  shadowSize: number;
  viewDistance: number;
  targetFps: number;
}

export const QUALITY: Record<QualityName, QualityPreset> = {
  low: { pixelRatio: 1, shadowSize: 0, viewDistance: 420, targetFps: 30 },
  medium: { pixelRatio: 1.5, shadowSize: 1024, viewDistance: 600, targetFps: 30 },
  high: { pixelRatio: 2, shadowSize: 2048, viewDistance: 800, targetFps: 60 },
  ultra: { pixelRatio: 2.5, shadowSize: 4096, viewDistance: 1000, targetFps: 60 },
};

export const isQualityName = (v: unknown): v is QualityName =>
  typeof v === 'string' && Object.hasOwn(QUALITY, v);

export interface DeviceHints {
  touch: boolean;
  cores: number;
  /** GB; undefined where the browser does not report it (Safari, Firefox). */
  memory: number | undefined;
}

export function detectQuality(d: DeviceHints): QualityName {
  if (d.touch) return d.cores <= 4 || (d.memory !== undefined && d.memory <= 3) ? 'low' : 'medium';
  return d.cores <= 4 || (d.memory !== undefined && d.memory <= 4) ? 'medium' : 'high';
}

/** Lowers render resolution when FPS drops and carefully raises it again. */
export class DynamicResolution {
  static readonly MIN = 0.55;
  scale = 1;
  private time = 0;
  private frames = 0;
  private goodSeconds = 0;
  /** Good seconds needed before raising; doubles when a raise did not hold. */
  private patience = 4;
  private sinceRaise = Infinity;

  constructor(public targetFps: number) {}

  /** Returns true when `scale` changed. */
  update(dt: number): boolean {
    this.time += dt;
    this.frames++;
    if (this.time < 1) return false;
    const fps = this.frames / this.time;
    this.sinceRaise += this.time;
    this.time = 0;
    this.frames = 0;

    if (fps < this.targetFps * 0.88) {
      this.goodSeconds = 0;
      if (this.scale <= DynamicResolution.MIN) return false;
      if (this.sinceRaise < 5) this.patience = Math.min(64, this.patience * 2);
      this.scale = Math.max(DynamicResolution.MIN, this.scale - 0.1);
      return true;
    }
    if (fps >= this.targetFps * 0.96 && this.scale < 1 && ++this.goodSeconds >= this.patience) {
      this.goodSeconds = 0;
      this.sinceRaise = 0;
      this.scale = Math.min(1, this.scale + 0.1);
      return true;
    }
    return false;
  }

  reset(targetFps: number): void {
    this.targetFps = targetFps;
    this.scale = 1;
    this.patience = 4;
    this.sinceRaise = Infinity;
    this.clearSamples();
  }

  /** Call after a pause, so the gap is not read as a slow frame. */
  clearSamples(): void {
    this.time = this.frames = this.goodSeconds = 0;
  }
}
