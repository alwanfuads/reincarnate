export type QualityName = 'low' | 'medium' | 'high' | 'ultra';

export interface QualityPreset {
  /** Upper bound for the device pixel ratio. */
  pixelRatio: number;
  /** Size of the 3D image relative to the canvas; the rest is made up by sharpening. */
  sceneScale: number;
  /** Shadow map size; 0 turns shadows off. */
  shadowSize: number;
  /** Half-width of the shadowed area around the player (metres). */
  shadowExtent: number;
  viewDistance: number;
  targetFps: number;
  /** Terrain tiles subdivide when closer than this many tile lengths. */
  terrainSplit: number;
  /** Ground may be off by this share of its distance before it gets more triangles. */
  terrainSlack: number;
  treeDistance: number;
  /** Stretches the distances at which plants switch to simpler models. */
  lodScale: number;
  grassRadius: number;
  /** Tufts per square metre. */
  grassDensity: number;
  rainDrops: number;
  lightShafts: boolean;
  /** Multisampling for the graded image with bloom; 0 draws straight to the screen. */
  postSamples: number;
  /** Water reflection resolution (0 = sky only) and how many frames each one lasts. */
  mirror: number;
  mirrorInterval: number;
  /** Matte everywhere; physically based for built things; or physically based for ground and rock too. */
  materials: 'matte' | 'built' | 'physical';
  /** Contact shading in creases and under things, in screen space. */
  occlusion: boolean;
  /** Width of the shadow filter in texels. */
  shadowSoftness: number;
  /** Use the reduced character mesh. */
  liteHero: boolean;
  /** Most other players drawn at once; the nearest come first. */
  crowd: number;
}

export const QUALITY: Record<QualityName, QualityPreset> = {
  low: {
    pixelRatio: 1, sceneScale: 1, shadowSize: 0, shadowExtent: 30, viewDistance: 1100, targetFps: 30, terrainSplit: 0.8, terrainSlack: 0.006,
    treeDistance: 430, lodScale: 0.7, grassRadius: 26, grassDensity: 4, rainDrops: 500, lightShafts: false,
    postSamples: 0, mirror: 0, mirrorInterval: 1, liteHero: true, crowd: 6, materials: 'matte', occlusion: false, shadowSoftness: 1,
  },
  medium: {
    pixelRatio: 2, sceneScale: 0.68, shadowSize: 1024, shadowExtent: 24, viewDistance: 1500, targetFps: 30, terrainSplit: 0.8, terrainSlack: 0.0025,
    treeDistance: 560, lodScale: 0.55, grassRadius: 31, grassDensity: 4, rainDrops: 1000, lightShafts: true,
    postSamples: 2, mirror: 0.35, mirrorInterval: 2, liteHero: true, crowd: 10, materials: 'built', occlusion: false, shadowSoftness: 1.2,
  },
  high: {
    pixelRatio: 2, sceneScale: 1, shadowSize: 2048, shadowExtent: 46, viewDistance: 2200, targetFps: 60, terrainSplit: 1.4, terrainSlack: 0.001,
    treeDistance: 640, lodScale: 1.3, grassRadius: 58, grassDensity: 9, rainDrops: 2200, lightShafts: true,
    postSamples: 4, mirror: 0.5, mirrorInterval: 1, liteHero: false, crowd: 23, materials: 'physical', occlusion: true, shadowSoftness: 1.8,
  },
  ultra: {
    pixelRatio: 2.5, sceneScale: 1, shadowSize: 4096, shadowExtent: 60, viewDistance: 2800, targetFps: 60, terrainSplit: 1.7, terrainSlack: 0.001,
    treeDistance: 760, lodScale: 1.7, grassRadius: 76, grassDensity: 11, rainDrops: 3500, lightShafts: true,
    postSamples: 4, mirror: 0.75, mirrorInterval: 1, liteHero: false, crowd: 23, materials: 'physical', occlusion: true, shadowSoftness: 1.8,
  },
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
