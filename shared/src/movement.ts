import { PLAYER, WORLD_RADIUS } from './constants';
import { clamp, damp, lerpAngle } from './math';
import type { Obstacle } from './terrain';

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Facing, radians. 0 looks along +Z. */
  yaw: number;
  grounded: boolean;
  stamina: number;
  exhausted: boolean;
}

export interface InputCommand {
  /** Strafe, -1 (left) to 1 (right). */
  moveX: number;
  /** -1 (back) to 1 (forward), relative to the camera. */
  moveY: number;
  /** Camera yaw, radians. */
  viewYaw: number;
  sprint: boolean;
  jump: boolean;
}

export interface MovementWorld {
  heightAt(x: number, z: number): number;
  obstacles: readonly Obstacle[];
}

export function createPlayerState(x: number, z: number, world: MovementWorld): PlayerState {
  return {
    x, y: world.heightAt(x, z), z,
    vx: 0, vy: 0, vz: 0,
    yaw: Math.PI,
    grounded: true,
    stamina: PLAYER.maxStamina,
    exhausted: false,
  };
}

/** Advances `s` in place by one tick. Pure logic: no DOM, no renderer. */
export function stepPlayer(s: PlayerState, cmd: InputCommand, world: MovementWorld, dt: number): void {
  // Never trust magnitudes: this also runs on the server later.
  let mx = Number.isFinite(cmd.moveX) ? cmd.moveX : 0;
  let my = Number.isFinite(cmd.moveY) ? cmd.moveY : 0;
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  const moving = len > 0.05;
  const viewYaw = Number.isFinite(cmd.viewYaw) ? cmd.viewYaw : 0;

  const sprinting = cmd.sprint && moving && !s.exhausted && s.stamina > 0;
  if (sprinting) s.stamina -= PLAYER.staminaDrain * dt;
  else s.stamina += PLAYER.staminaRegen * dt;

  if (cmd.jump && s.grounded && s.stamina >= PLAYER.jumpStaminaCost) {
    s.vy = PLAYER.jumpSpeed;
    s.grounded = false;
    s.stamina -= PLAYER.jumpStaminaCost;
  }
  s.stamina = clamp(s.stamina, 0, PLAYER.maxStamina);
  if (s.stamina === 0) s.exhausted = true;
  else if (s.stamina >= PLAYER.sprintUnlock) s.exhausted = false;

  const speed = moving ? (sprinting ? PLAYER.sprintSpeed : PLAYER.walkSpeed) : 0;
  const sin = Math.sin(viewYaw);
  const cos = Math.cos(viewYaw);
  const targetX = (cos * mx - sin * my) * speed;
  const targetZ = (-sin * mx - cos * my) * speed;
  const k = damp(s.grounded ? PLAYER.groundAccel : PLAYER.airAccel, dt);
  s.vx += (targetX - s.vx) * k;
  s.vz += (targetZ - s.vz) * k;
  if (moving) s.yaw = lerpAngle(s.yaw, Math.atan2(targetX, targetZ), damp(PLAYER.turnRate, dt));

  s.x += s.vx * dt;
  s.z += s.vz * dt;
  resolveObstacles(s, world);

  const r = Math.hypot(s.x, s.z);
  if (r > WORLD_RADIUS) {
    s.x *= WORLD_RADIUS / r;
    s.z *= WORLD_RADIUS / r;
  }

  s.vy -= PLAYER.gravity * dt;
  s.y += s.vy * dt;
  const ground = world.heightAt(s.x, s.z);
  if (s.y <= ground || (s.grounded && s.y - ground < PLAYER.groundSnap)) {
    s.y = ground;
    s.vy = 0;
    s.grounded = true;
  } else {
    s.grounded = false;
  }
}

function resolveObstacles(s: PlayerState, world: MovementWorld): void {
  for (const o of world.obstacles) {
    const dx = s.x - o.x;
    const dz = s.z - o.z;
    const min = o.radius + PLAYER.radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min || s.y > world.heightAt(o.x, o.z) + o.height) continue;
    const d = Math.sqrt(d2);
    const nx = d > 1e-6 ? dx / d : 1;
    const nz = d > 1e-6 ? dz / d : 0;
    s.x = o.x + nx * min;
    s.z = o.z + nz * min;
    // Remove only the inward velocity, so the player slides along the rock.
    const into = s.vx * nx + s.vz * nz;
    if (into < 0) {
      s.vx -= into * nx;
      s.vz -= into * nz;
    }
  }
}
