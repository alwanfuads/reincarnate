import { clamp, damp, lerp, type MovementWorld } from '@reincarnate/shared';
import { PerspectiveCamera, Vector3 } from 'three';
import type { Input } from '../input/input';

const FOCUS_HEIGHT = 1.65;
const MIN_CLEARANCE = 0.35;

/** Third-person orbit camera. Yaw is immediate; distance and focus are smoothed. */
export class FollowCamera {
  readonly camera = new PerspectiveCamera(58, 1, 0.15, 1000);
  yaw = 0.35;
  private pitch = 0.16;
  private targetDist = 5.6;
  private dist = 5.6;
  private readonly focus = new Vector3();

  constructor(private readonly world: MovementWorld) {}

  snap(x: number, y: number, z: number): void {
    this.focus.set(x, y + FOCUS_HEIGHT, z);
    this.dist = this.targetDist;
  }

  resize(width: number, height: number, far: number, menu: boolean): void {
    this.camera.aspect = width / height;
    // Portrait phones get a taller view, otherwise the scene feels cropped.
    this.camera.fov = width < height ? 70 : 58;
    this.camera.far = far;
    // Beside a landscape menu, slide the character into the free half.
    if (menu && width > height) this.camera.setViewOffset(width, height, -width * 0.2, 0, width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  update(input: Input, x: number, y: number, z: number, dt: number): void {
    this.yaw -= input.lookX;
    this.pitch = clamp(this.pitch + input.lookY, -0.45, 1.25);
    this.targetDist = clamp(this.targetDist + input.zoom * 0.6, 2.4, 11);
    input.lookX = input.lookY = input.zoom = 0;

    const f = this.focus;
    const k = damp(22, dt);
    f.x = lerp(f.x, x, k);
    f.z = lerp(f.z, z, k);
    f.y = lerp(f.y, y + FOCUS_HEIGHT, damp(12, dt));

    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);

    // Walk the boom outwards and stop before terrain or a rock blocks the view.
    let free = this.targetDist;
    for (let d = 0.6; d <= this.targetDist; d += 0.3) {
      if (this.blocked(f.x + sy * cp * d, f.y + sp * d, f.z + cy * cp * d)) {
        free = Math.max(0.6, d - 0.3);
        break;
      }
    }
    // Pull in at once, ease back out.
    this.dist = free < this.dist ? free : lerp(this.dist, free, damp(5, dt));

    this.camera.position.set(
      f.x + sy * cp * this.dist,
      f.y + sp * this.dist,
      f.z + cy * cp * this.dist,
    );
    this.camera.lookAt(f);
  }

  private blocked(x: number, y: number, z: number): boolean {
    if (y < Math.max(this.world.heightAt(x, z), this.world.waterLevel) + MIN_CLEARANCE) return true;
    for (const o of this.world.obstaclesNear(x, z)) {
      // Trunks are too thin to hide the player; reacting to them would make the camera jerk.
      if (o.radius < 0.6) continue;
      const dx = x - o.x;
      const dz = z - o.z;
      const r = o.radius + 0.25;
      if (dx * dx + dz * dz < r * r && y < o.y + o.height + 0.2) return true;
    }
    return false;
  }
}
