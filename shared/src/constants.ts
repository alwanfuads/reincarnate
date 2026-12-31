/** Simulation rate. Client prediction and the future server must share it. */
export const TICK_RATE = 60;
export const FIXED_DT = 1 / TICK_RATE;

export const WORLD_SEED = 20261;
/** Side of the generated world (metres), centred on the origin. */
export const WORLD_SIZE = 4096;
/** Radius of the walkable area; border mountains rise just inside it. */
export const WORLD_RADIUS = 1650;
/** One level for the river, ponds and the spirit lake. */
export const WATER_Y = -3;
/** Side of a prop / obstacle chunk (metres). */
export const CHUNK = 64;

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
  /** Steepest walkable slope (rise over run). */
  maxSlope: 1.15,
  /** Feet never sink further than this below the water surface. */
  floatDepth: 1.25,
  swimSpeed: 0.55,
} as const;
