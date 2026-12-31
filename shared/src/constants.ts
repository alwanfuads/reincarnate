/** Simulation rate. Client prediction and the future server must share it. */
export const TICK_RATE = 60;
export const FIXED_DT = 1 / TICK_RATE;

export const WORLD_SEED = 20261;
/** Radius (metres) of the walkable Phase 1 test valley. */
export const WORLD_RADIUS = 180;

export const PLAYER = {
  radius: 0.4,
  walkSpeed: 4.2,
  sprintSpeed: 8.5,
  groundAccel: 14,
  airAccel: 3,
  turnRate: 14,
  gravity: 22,
  jumpSpeed: 8.2,
  maxStamina: 100,
  staminaDrain: 14,
  staminaRegen: 20,
  jumpStaminaCost: 6,
  /** After running dry, sprint stays locked until stamina recovers to this. */
  sprintUnlock: 20,
  /** Keeps feet glued to the ground when walking downhill (metres). */
  groundSnap: 0.35,
} as const;
