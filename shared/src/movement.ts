import { PLAYER, WORLD } from './constants';
import { clamp, damp, lerpAngle } from './math';
import { handyNear, seatNear } from './rooms';
import type { Seat } from './terrain';

export type MoveMode = 'ground' | 'air' | 'swim' | 'climb' | 'glide' | 'sit';

export interface PlayerState {
  /** Feet position. */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Facing, radians. 0 looks along +Z. */
  yaw: number;
  mode: MoveMode;
  stamina: number;
  exhausted: boolean;
  /** Seconds since the feet last touched ground. In water: 1 while diving, 0 while floating up. */
  airTime: number;
  /** Seconds a recent jump press stays valid. */
  jumpBuffer: number;
  jumpHeld: boolean;
  useHeld: boolean;
  /** Seconds spent pushing into a wall; negative while re-grabbing is blocked. */
  grab: number;
  /** Outward normal of the wall being climbed. While seated `ny` runs from 0 to 1 over one sip of tea. */
  nx: number;
  ny: number;
  nz: number;
}

/** The numbers of a state that travel over the network, as 32-bit floats. */
export const FLOATS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'stamina', 'airTime', 'jumpBuffer', 'grab', 'nx', 'ny', 'nz'] as const;

export interface InputCommand {
  /** Strafe, -1 (left) to 1 (right). */
  moveX: number;
  /** -1 (back) to 1 (forward), relative to the camera. */
  moveY: number;
  /** Camera yaw, radians. */
  viewYaw: number;
  sprint: boolean;
  /** Held state; presses are detected inside the simulation. Rises under water. */
  jump: boolean;
  /** Sit down, or take a sip when seated; held in deep water it dives. */
  use?: boolean;
}

export interface RayHit {
  distance: number;
  nx: number;
  ny: number;
  nz: number;
}

/** What the movement rules need to know about the world. */
export interface MotionWorld {
  waterLevel: number;
  /** Places to sit that players have built. */
  seats?: readonly Seat[];
  heightAt(x: number, z: number): number;
  /** Loads collision around a point. */
  ensure(x: number, z: number): void;
  /** Sweeps the player capsule and writes the new feet position. Returns true when grounded. */
  move(x: number, y: number, z: number, dx: number, dy: number, dz: number, snap: boolean, out: { x: number; y: number; z: number }): boolean;
  climbRay(x: number, y: number, z: number, dx: number, dz: number, max: number): RayHit | null;
  /** Horizontal ray that sees everything except trees. */
  stepRay(x: number, y: number, z: number, dx: number, dz: number, max: number): RayHit | null;
  groundRay(x: number, y: number, z: number, max: number): RayHit | null;
}

const STEEP = Math.cos(Math.atan(PLAYER.maxSlope));
const COYOTE = 0.1;
const JUMP_BUFFER = 0.13;
/** Seconds one sip takes. */
const SIP = 4;
const out = { x: 0, y: 0, z: 0 };

export function createPlayerState(x: number, z: number, world: Pick<MotionWorld, 'heightAt' | 'waterLevel'>): PlayerState {
  return {
    x, y: Math.max(world.heightAt(x, z), world.waterLevel - PLAYER.floatDepth), z,
    vx: 0, vy: 0, vz: 0,
    yaw: Math.PI,
    mode: 'ground',
    stamina: PLAYER.maxStamina,
    exhausted: false,
    airTime: 0,
    jumpBuffer: 0,
    jumpHeld: false,
    useHeld: false,
    grab: 0,
    nx: 0, ny: 0, nz: 1,
  };
}

/** Advances `s` in place by one tick. No DOM, no renderer: the server runs the same code. */
export function stepPlayer(s: PlayerState, cmd: InputCommand, world: MotionWorld, dt: number): void {
  // Never trust magnitudes: this also runs on the server later.
  let mx = Number.isFinite(cmd.moveX) ? cmd.moveX : 0;
  let my = Number.isFinite(cmd.moveY) ? cmd.moveY : 0;
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  const view = Number.isFinite(cmd.viewYaw) ? cmd.viewYaw : 0;
  const pressed = cmd.jump && !s.jumpHeld;
  s.jumpHeld = cmd.jump;
  const use = cmd.use === true && !s.useHeld;
  s.useHeld = cmd.use === true;
  s.jumpBuffer = pressed ? JUMP_BUFFER : Math.max(0, s.jumpBuffer - dt);
  if (s.grab < 0) s.grab = Math.min(0, s.grab + dt);

  world.ensure(s.x, s.z);
  const { seat, door } = use && s.mode === 'ground' ? handyNear(s.x, s.y, s.z, world.seats) : {};
  if (door) {
    Object.assign(s, { x: door.x, y: door.y, z: door.z, yaw: door.yaw, vx: 0, vy: 0, vz: 0, jumpBuffer: 0 });
    world.ensure(s.x, s.z);
  } else if (seat) Object.assign(s, { x: seat.x, y: seat.y, z: seat.z, yaw: seat.yaw }, { mode: 'sit', vx: 0, vy: 0, vz: 0, ny: 0, jumpBuffer: 0 });
  else if (s.mode === 'sit') rest(s, len > 0.4 || pressed, use, seatNear(s.x, s.y, s.z, world.seats), dt);
  else if (s.mode === 'climb') climb(s, mx, my, pressed, world, dt);
  else travel(s, mx, my, len > 0.05, view, cmd.sprint, pressed, world, dt);

  s.stamina = clamp(s.stamina, 0, PLAYER.maxStamina);
  if (s.stamina === 0) s.exhausted = true;
  else if (s.stamina >= PLAYER.sprintUnlock) s.exhausted = false;

  s.x = clamp(s.x, WORLD.west, WORLD.east);
  s.z = clamp(s.z, WORLD.north, WORLD.south);
  // Safety net: nothing may end up below the terrain, whatever the colliders did.
  const floor = world.heightAt(s.x, s.z);
  if (s.y < floor - 1) {
    s.y = floor + 0.05;
    s.vy = 0;
  }
  // Same precision as on the wire, or client and server start a hair apart and collisions magnify it.
  for (const k of FLOATS) s[k] = Math.fround(s[k]);
}

/** Seated: drink, or get up: behind a stool, in front of a chair. */
function rest(s: PlayerState, leave: boolean, use: boolean, seat: Seat | undefined, dt: number): void {
  s.stamina += PLAYER.staminaRegen * dt;
  if (leave || (use && seat?.tea === false)) {
    const way = seat?.back ? 0.72 : -0.6;
    s.x += Math.sin(s.yaw) * way;
    s.z += Math.cos(s.yaw) * way;
    s.y += 0.02;
    s.mode = 'ground';
    s.ny = 0;
    s.jumpBuffer = 0;
  } else if (s.ny > 0) {
    s.ny += dt / SIP;
    if (s.ny >= 1) s.ny = 0;
  } else if (use) s.ny = dt / SIP;
}

function travel(
  s: PlayerState, mx: number, my: number, moving: boolean, view: number, sprint: boolean, pressed: boolean,
  world: MotionWorld, dt: number,
): void {
  const sin = Math.sin(view);
  const cos = Math.cos(view);
  const wx = cos * mx - sin * my;
  const wz = -sin * mx - cos * my;

  if (moving && tryGrab(s, wx, wz, world, dt)) return;

  // Dive where it is deep enough, for as long as the breath lasts.
  const surface = world.waterLevel - PLAYER.floatDepth;
  if (s.mode === 'swim') {
    if (s.exhausted) s.airTime = 0;
    else if (s.useHeld && world.heightAt(s.x, s.z) < world.waterLevel - 2.2) s.airTime = 1;
  }
  const diving = s.mode === 'swim' && s.airTime > 0;

  const sprinting = sprint && moving && !s.exhausted && s.mode !== 'glide';
  if (s.mode === 'glide') s.stamina -= PLAYER.glideDrain * dt;
  else if (diving) s.stamina -= (PLAYER.breathDrain + (sprinting ? 2 : 0)) * dt;
  else if (sprinting && s.mode !== 'air') s.stamina -= PLAYER.staminaDrain * dt;
  else if (s.mode === 'ground') s.stamina += PLAYER.staminaRegen * dt;
  else if (s.mode === 'swim') s.stamina += PLAYER.staminaRegen * 0.3 * dt;

  const canJump = s.mode === 'ground' || (s.mode === 'air' && s.airTime < COYOTE && s.vy <= 0);
  if (s.jumpBuffer > 0 && canJump && s.stamina >= PLAYER.jumpStaminaCost) {
    s.mode = 'air';
    s.vy = PLAYER.jumpSpeed;
    s.airTime = COYOTE;
    s.jumpBuffer = 0;
    s.stamina -= PLAYER.jumpStaminaCost;
  } else if (pressed && s.mode === 'air' && s.airTime > 0.2 && !s.exhausted) {
    s.mode = 'glide';
    s.jumpBuffer = 0;
  } else if (s.mode === 'glide' && (pressed || s.stamina <= 0)) {
    s.mode = 'air';
    s.jumpBuffer = 0;
  }

  // Horizontal velocity eases towards the wish direction.
  const depth = clamp((world.waterLevel - s.y) / PLAYER.floatDepth, 0, 1);
  let speed: number = sprinting ? PLAYER.sprintSpeed : PLAYER.walkSpeed;
  let accel: number = PLAYER.groundAccel;
  if (s.mode === 'air') accel = PLAYER.airAccel;
  else if (s.mode === 'glide') {
    speed = PLAYER.glideSpeed;
    accel = PLAYER.airAccel;
  } else if (s.mode === 'swim') {
    speed *= PLAYER.swimSpeed;
    accel = 5;
  } else speed *= 1 - depth * (1 - PLAYER.swimSpeed);
  const k = damp(accel, dt);
  s.vx += (wx * speed - s.vx) * k;
  s.vz += (wz * speed - s.vz) * k;
  if (moving) {
    const turn = s.mode === 'ground' ? PLAYER.turnRate : s.mode === 'glide' ? 4 : 7;
    s.yaw = lerpAngle(s.yaw, Math.atan2(wx, wz), damp(turn, dt));
  }

  // Only a token push: ground snapping does the work, and more would slow uphill walking.
  const stepping = s.mode === 'ground' && moving && facesStep(s, wx, wz, world);
  if (s.mode === 'ground') s.vy = stepping ? PLAYER.stepSpeed : -0.2;
  else if (s.mode === 'air') s.vy = Math.max(-PLAYER.maxFall, s.vy - PLAYER.gravity * dt);
  else if (s.mode === 'glide') s.vy += (-PLAYER.glideFall - s.vy) * damp(5, dt);
  else if (diving) s.vy += ((s.jumpHeld ? 2.9 : s.useHeld ? -2.9 : 0) - s.vy) * damp(4, dt);
  else s.vy += (clamp((surface - s.y) * 4, -3, 3) - s.vy) * damp(5, dt);

  const dx = s.vx * dt;
  const dz = s.vz * dt;
  const y0 = s.y;
  let grounded = world.move(s.x, s.y, s.z, dx, s.vy * dt, dz, s.mode === 'ground' && !stepping, out);
  if (stepping) grounded = true;
  // The solver can miss contact for a tick on uneven ground; believe it only when the floor is gone.
  if (!grounded && s.mode === 'ground') {
    const floor = world.groundRay(out.x, out.y + 0.4, out.z, 0.52);
    grounded = floor !== null && floor.ny > STEEP;
  }
  // Bleed off speed only when something really blocks the way, not on every small slope.
  const wanted = Math.hypot(dx, dz);
  if (wanted > 1e-4) {
    const share = ((out.x - s.x) * dx + (out.z - s.z) * dz) / (wanted * wanted);
    if (share < 0.35 && !stepping) {
      s.vx *= Math.max(0, share);
      s.vz *= Math.max(0, share);
    }
  }
  if (s.vy > 0 && out.y - y0 < s.vy * dt * 0.4) s.vy = 0;
  s.x = out.x;
  s.y = out.y;
  s.z = out.z;

  // Sliding down a slope too steep to stand on is falling. Resting in a crease is not.
  if (grounded && s.y < y0 - 0.004) {
    const hit = world.groundRay(s.x, s.y + 0.5, s.z, 1.3);
    if (hit && hit.ny < STEEP - 0.02 && s.mode !== 'ground') grounded = false;
  }
  if (s.mode === 'swim') {
    // Back among the waves, or wading out.
    if (s.airTime > 0 && !s.useHeld && s.y > surface - 0.05) s.airTime = 0;
    if (grounded && s.y > surface + 0.12) {
      s.mode = 'ground';
      s.airTime = 0;
    }
  } else if (s.y < world.waterLevel - PLAYER.floatDepth + 0.04 && !(grounded && s.y > world.waterLevel - PLAYER.floatDepth)) {
    s.mode = 'swim';
    s.airTime = 0;
  } else if (grounded && (s.vy <= 0 || stepping)) {
    s.mode = 'ground';
    s.airTime = 0;
  } else {
    if (s.mode === 'ground') {
      s.mode = 'air';
      s.vy = 0;
      s.airTime = 0;
    }
    s.airTime += dt;
  }
}

/** True when a ledge low enough to walk onto is right in front of the feet. */
function facesStep(s: PlayerState, wx: number, wz: number, world: MotionWorld): boolean {
  const len = Math.hypot(wx, wz);
  const dx = wx / len;
  const dz = wz / len;
  const low = world.stepRay(s.x, s.y + 0.06, s.z, dx, dz, PLAYER.radius + 0.12);
  return low !== null && low.ny < 0.3 && !world.stepRay(s.x, s.y + PLAYER.stepHeight, s.z, dx, dz, PLAYER.radius + 0.3);
}

/** Starts climbing after a short push into a steep wall, or at once when airborne. */
function tryGrab(s: PlayerState, wx: number, wz: number, world: MotionWorld, dt: number): boolean {
  if (s.mode === 'swim' || s.grab < 0 || s.exhausted || s.stamina < 8) return false;
  const len = Math.hypot(wx, wz);
  if (len < 0.3) {
    s.grab = 0;
    return false;
  }
  const dx = wx / len;
  const dz = wz / len;
  const reach = PLAYER.radius + 0.35;
  let hit = world.climbRay(s.x, s.y + 1.1, s.z, dx, dz, reach);
  if (!hit) {
    // A wall that leans away is out of reach of the chest while the feet already stand against it.
    const foot = world.climbRay(s.x, s.y + 0.4, s.z, dx, dz, reach);
    if (foot && foot.ny > 0 && foot.ny <= STEEP) hit = world.climbRay(s.x, s.y + 1.1, s.z, dx, dz, reach + 0.55);
  }
  const facing = hit ? -(hit.nx * dx + hit.nz * dz) : 0;
  if (!hit || hit.ny > STEEP || hit.ny < -0.5 || facing < 0.55 || !world.climbRay(s.x, s.y + 1.6, s.z, dx, dz, reach + 0.6)) {
    s.grab = 0;
    return false;
  }
  s.grab += dt;
  if (s.mode === 'ground' ? s.grab < 0.22 : s.vy > 4 || s.airTime < 0.15) return false;
  s.mode = 'climb';
  s.grab = 0;
  s.nx = hit.nx;
  s.ny = hit.ny;
  s.nz = hit.nz;
  s.vx = s.vy = s.vz = 0;
  return true;
}

function climb(s: PlayerState, mx: number, my: number, pressed: boolean, world: MotionWorld, dt: number): void {
  const flat = Math.hypot(s.nx, s.nz) || 1;
  const dx = -s.nx / flat;
  const dz = -s.nz / flat;
  const letGo = (vx: number, vy: number, vz: number, block: number) => {
    s.mode = 'air';
    s.vx = vx;
    s.vy = vy;
    s.vz = vz;
    s.airTime = COYOTE;
    s.jumpBuffer = 0;
    s.grab = -block;
  };
  if (pressed) {
    letGo(-dx * 5, 6, -dz * 5, 0.5);
    s.yaw = Math.atan2(-dx, -dz);
    return;
  }
  if (s.stamina <= 0) {
    letGo(-dx, 0, -dz, 1);
    return;
  }
  const hit = world.climbRay(s.x, s.y + 1.1, s.z, dx, dz, 1.3);
  if (!hit || hit.ny > STEEP) {
    // Chest is above the edge: pull up onto the ledge.
    const feet = world.climbRay(s.x, s.y + 0.35, s.z, dx, dz, 1.3);
    if (my > 0 || hit) letGo(dx * 3.4, feet || hit ? 6.4 : 3, dz * 3.4, 0.35);
    else if (!feet) letGo(0, 0, 0, 0.35);
    else s.vx = s.vy = s.vz = 0;
    return;
  }
  // Ease between facets so the body does not snap.
  const e = damp(12, dt);
  s.nx += (hit.nx - s.nx) * e;
  s.ny += (hit.ny - s.ny) * e;
  s.nz += (hit.nz - s.nz) * e;
  const l = Math.hypot(s.nx, s.ny, s.nz) || 1;
  s.nx /= l;
  s.ny /= l;
  s.nz /= l;

  // Tangents of the wall: "up" follows its slope, "right" stays level.
  const tx = -s.nx * s.ny;
  const ty = 1 - s.ny * s.ny;
  const tz = -s.nz * s.ny;
  const tl = Math.hypot(tx, ty, tz) || 1;
  const v = PLAYER.climbSpeed;
  const stick = clamp((hit.distance - PLAYER.radius - 0.08) * 8, -2, 3);
  s.vx = (-dz * mx + (tx / tl) * my) * v + dx * stick;
  s.vy = (ty / tl) * my * v;
  s.vz = (dx * mx + (tz / tl) * my) * v + dz * stick;
  s.stamina -= PLAYER.climbDrain * Math.min(1, Math.hypot(mx, my)) * dt;
  s.yaw = lerpAngle(s.yaw, Math.atan2(dx, dz), damp(14, dt));

  const grounded = world.move(s.x, s.y, s.z, s.vx * dt, s.vy * dt, s.vz * dt, false, out);
  s.x = out.x;
  s.y = out.y;
  s.z = out.z;
  s.airTime = 0;
  if (my < -0.1 && (grounded || s.y < world.waterLevel - 0.9)) {
    s.mode = grounded ? 'ground' : 'swim';
    s.grab = -0.4;
  }
}
