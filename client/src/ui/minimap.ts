import type { Generator } from '../world/generator';
import { MAP_PX, MAP_SCALE, MAP_SIDE } from '../world/map-tile';

export interface Mark { x: number; z: number; kind: 'home' | 'trader' | 'player' | 'foe' | 'pin' }
/** Metres from the middle of the map to its rim. */
const REACH = 62;
export const COLORS: Record<Mark['kind'], string> = { home: '#ffd97a', trader: '#8fd6ff', player: '#f4f0e4', foe: '#ff4b3e', pin: '#ff9ec0' };

/** The player, pointing up. */
export function drawArrow(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.beginPath();
  for (const [u, v] of [[0, -0.062], [0.043, 0.046], [0, 0.02], [-0.043, 0.046]] as const) ctx.lineTo(u * size, v * size);
  ctx.closePath();
  ctx.fillStyle = '#fff8e6';
  ctx.fill();
  ctx.lineWidth = size * 0.014;
  ctx.strokeStyle = '#10201f';
  ctx.stroke();
}

/** A round map with north at the top. Pieces of it are painted in the background as the player gets near. */
export class Minimap {
  private readonly tiles = new Map<string, HTMLCanvasElement | null>();
  private readonly ctx: CanvasRenderingContext2D;
  private drawn = '';
  private painting = false;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly generator: Generator) {
    this.ctx = canvas.getContext('2d')!;
  }

  private tile(ix: number, iz: number): HTMLCanvasElement | null {
    const key = `${ix},${iz}`;
    const have = this.tiles.get(key);
    if (have !== undefined) return have;
    // One at a time, so that the world itself is never kept waiting.
    if (this.painting) return null;
    this.painting = true;
    this.tiles.set(key, null);
    this.generator.map(ix, iz, (px) => {
      this.painting = false;
      const c = document.createElement('canvas');
      c.width = c.height = MAP_PX;
      c.getContext('2d')!.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, MAP_PX, MAP_PX), 0, 0);
      this.tiles.set(key, c);
      if (this.tiles.size > 220) this.tiles.delete(this.tiles.keys().next().value!);
      this.drawn = '';
    });
    return null;
  }

  draw(x: number, z: number, yaw: number, look: number, marks: readonly Mark[]): void {
    const key = [x.toFixed(1), z.toFixed(1), yaw.toFixed(2), look.toFixed(2), ...marks.map((m) => `${m.kind}${m.x.toFixed(0)},${m.z.toFixed(0)}`)].join();
    if (key === this.drawn) return;
    this.drawn = key;
    const { ctx, canvas } = this;
    const size = canvas.width;
    const k = size / (REACH * 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#5d6a55';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingQuality = 'high';
    for (let b = Math.floor((z - REACH) / MAP_SIDE); b * MAP_SIDE < z + REACH; b++) for (let a = Math.floor((x - REACH) / MAP_SIDE); a * MAP_SIDE < x + REACH; a++) {
      const t = this.tile(a, b);
      // A hair larger than itself, so that no seams show.
      if (!t) this.drawn = '';
      else ctx.drawImage(t, (a * MAP_SIDE - x + REACH) * k - 0.5, (b * MAP_SIDE - z + REACH) * k - 0.5, MAP_PX * MAP_SCALE * k + 1, MAP_PX * MAP_SCALE * k + 1);
    }
    const mid = size / 2;
    for (const m of marks) {
      let [dx, dz] = [(m.x - x) * k, (m.z - z) * k];
      const d = Math.hypot(dx, dz);
      const rim = mid - size * 0.06;
      if (d > rim) {
        // Homes, traders and the player's own mark stay visible at the rim to lead the way.
        if (m.kind === 'player' || m.kind === 'foe') continue;
        [dx, dz] = [(dx / d) * rim, (dz / d) * rim];
      }
      ctx.beginPath();
      ctx.arc(mid + dx, mid + dz, size * 0.03, 0, 7);
      ctx.fillStyle = COLORS[m.kind];
      ctx.fill();
      ctx.lineWidth = size * 0.012;
      ctx.strokeStyle = '#10201f';
      ctx.stroke();
    }
    ctx.translate(mid, mid);
    // Where the camera looks, and where the player faces.
    ctx.rotate(-look);
    const cone = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.3);
    cone.addColorStop(0, 'rgb(255 248 230 / 0.5)');
    cone.addColorStop(1, 'rgb(255 248 230 / 0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, size * 0.3, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45);
    ctx.fill();
    ctx.rotate(look + Math.PI - yaw);
    drawArrow(ctx, size);
  }
}
