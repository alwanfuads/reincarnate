import { PLAYER, WORLD_RADIUS } from './constants';
import { clamp, damp, lerpAngle } from './math';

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

/** Vertical-cylinder obstacle standing on `y`. */
export interface Obstacle {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
}

export interface MovementWorld {
  waterLevel: number;
  heightAt(x: number, z: number): number;
  /** Every obstacle that can touch something at this position. */
  obstaclesNear(x: number, z: number): readonly Obstacle[];
}

/** Lowest height feet can reach: terrain, or floating depth in deep water. */
export const floorAt = (world: MovementWorld, x: number, z: number): number =>
  Math.max(world.heightAt(x, z), world.waterLevel - PLAYER.floatDepth);

export function createPlayerState(x: number, z: number, world: MovementWorld): PlayerState {
  return {
    x, y: floorAt(world, x, z), z,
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

  const depth = clamp((world.waterLevel - s.y) / PLAYER.floatDepth, 0, 1);
  const wade = 1 - depth * (1 - PLAYER.swimSpeed);
  const speed = moving ? (sprinting ? PLAYER.sprintSpeed : PLAYER.walkSpeed) * wade : 0;
  const sin = Math.sin(viewYaw);
  const cos = Math.cos(viewYaw);
  const targetX = (cos * mx - sin * my) * speed;
  const targetZ = (-sin * mx - cos * my) * speed;
  const k = damp(s.grounded ? PLAYER.groundAccel : PLAYER.airAccel, dt);
  s.vx += (targetX - s.vx) * k;
  s.vz += (targetZ - s.vz) * k;
  if (moving) s.yaw = lerpAngle(s.yaw, Math.atan2(targetX, targetZ), damp(PLAYER.turnRate, dt));

  if (s.grounded) limitSlope(s, world, dt);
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
  const ground = floorAt(world, s.x, s.z);
  if (s.y <= ground || (s.grounded && s.y - ground < PLAYER.groundSnap)) {
    s.y = ground;
    s.vy = 0;
    s.grounded = true;
  } else {
    s.grounded = false;
  }
}

/** Blocks walking up cliffs and slides the player down them. */
function limitSlope(s: PlayerState, world: MovementWorld, dt: number): void {
  const e = 0.5;
  const gx = (floorAt(world, s.x + e, s.z) - floorAt(world, s.x - e, s.z)) / (2 * e);
  const gz = (floorAt(world, s.x, s.z + e) - floorAt(world, s.x, s.z - e)) / (2 * e);
  const slope = Math.hypot(gx, gz);
  if (slope <= PLAYER.maxSlope) return;
  const nx = gx / slope;
  const nz = gz / slope;
  const uphill = s.vx * nx + s.vz * nz;
  if (uphill > 0) {
    s.vx -= uphill * nx;
    s.vz -= uphill * nz;
  }
  const slide = Math.min(1, slope - PLAYER.maxSlope) * PLAYER.gravity * dt;
  s.vx -= nx * slide;
  s.vz -= nz * slide;
}

function resolveObstacles(s: PlayerState, world: MovementWorld): void {
  for (const o of world.obstaclesNear(s.x, s.z)) {
    const dx = s.x - o.x;
    const dz = s.z - o.z;
    const min = o.radius + PLAYER.radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min || s.y > o.y + o.height) continue;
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
