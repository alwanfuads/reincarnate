import { WATER_Y, brookAt, clamp, damp, heightAt, lerp } from '@reincarnate/shared';
import type { Physics } from '@reincarnate/shared/physics';
import { PerspectiveCamera, Vector3 } from 'three';
import type { Input } from '../input/input';

const FOCUS_HEIGHT = 1.65;
const MIN_CLEARANCE = 0.35;

/** Third-person orbit camera. Yaw is immediate; distance and focus are smoothed. */
export class FollowCamera {
  readonly camera = new PerspectiveCamera(50, 1, 0.15, 1000);
  yaw = 0.05;
  private pitch = 0.035;
  private targetDist = 5.6;
  private dist = 5.6;
  private readonly focus = new Vector3();

  /** Set once collision has loaded; until then only terrain blocks the view. */
  physics: Physics | null = null;

  /** 1 right after entering the world, easing to 0 as the camera glides in behind the hero. */
  intro = 0;
  /** A jolt from a heavy blow, 0..1; fades by itself. */
  jolt = 0;
  private time = 0;

  /** Level view, as composed places are meant to be seen first. */
  face(yaw: number, pitch = 0.035): void {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  snap(x: number, y: number, z: number): void {
    this.focus.set(x, y + FOCUS_HEIGHT, z);
    this.dist = this.targetDist;
  }

  resize(width: number, height: number, far: number, menu: boolean): void {
    this.camera.aspect = width / height;
    // Portrait phones get a taller view, otherwise the scene feels cropped.
    this.camera.fov = width < height ? 66 : 50;
    this.camera.far = far;
    // Beside a landscape menu, slide the character into the free half.
    if (menu && width > height) this.camera.setViewOffset(width, height, -width * 0.2, 0, width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  update(input: Input, x: number, y: number, z: number, dt: number): void {
    this.yaw -= input.lookX;
    this.pitch = clamp(this.pitch + input.lookY, this.focus.y < WATER_Y - 0.35 ? -0.08 : -0.45, 1.25);
    this.targetDist = clamp(this.targetDist + input.zoom * 0.6, 2.4, 11);
    input.lookX = input.lookY = input.zoom = 0;

    const f = this.focus;
    const k = damp(22, dt);
    f.x = lerp(f.x, x, k);
    f.z = lerp(f.z, z, k);
    f.y = lerp(f.y, y + FOCUS_HEIGHT, damp(12, dt));

    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    this.intro = Math.max(0, this.intro - dt / 3.4);
    const glide = this.intro * this.intro * (3 - 2 * this.intro);
    const pitch = this.pitch + glide * 0.3;
    const reach = this.targetDist + glide * 13;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);

    // Stop the boom before a rock, building or hill blocks the view.
    let free = this.physics?.viewDistance(f.x, f.y, f.z, sy * cp, sp, cy * cp, reach + 0.3) ?? reach;
    free = clamp(free - 0.3, 0.6, reach);
    // A diver is watched from under the water, everyone else from above it.
    const sunk = f.y < WATER_Y - 0.35;
    for (let d = 0.6; d <= free; d += 0.3) {
      const [bx, bz] = [f.x + sy * cp * d, f.z + cy * cp * d];
      const bed = Math.max(heightAt(bx, bz), brookAt(bx, bz));
      const ground = sunk ? bed : Math.max(bed, WATER_Y);
      if (f.y + sp * d < ground + MIN_CLEARANCE || (sunk && f.y + sp * d > WATER_Y - 0.25)) {
        free = Math.max(0.6, d - 0.3);
        break;
      }
    }
    // Pull in at once, ease back out.
    this.dist = free < this.dist || glide > 0 ? free : lerp(this.dist, free, damp(5, dt));

    this.camera.position.set(
      f.x + sy * cp * this.dist,
      f.y + sp * this.dist,
      f.z + cy * cp * this.dist,
    );
    this.camera.lookAt(f);
    this.time += dt;
    this.jolt = this.jolt < 0.01 ? 0 : this.jolt * Math.exp(-dt * 8);
    if (this.jolt) {
      this.camera.rotateX(Math.sin(this.time * 71) * this.jolt * 0.013);
      this.camera.rotateZ(Math.sin(this.time * 59) * this.jolt * 0.011);
    }
  }
}
