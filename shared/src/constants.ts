/** Simulation rate. Client prediction and the future server must share it. */
export const TICK_RATE = 60;
export const FIXED_DT = 1 / TICK_RATE;

export const WORLD_SEED = 20261;
/** Side of the land that is drawn (metres), centred on the origin. */
export const WORLD_SIZE = 8192;
/** How far one may go: the map of Asia from Persia to all of Japan and Indonesia, which ends in mist. Players arrive at the origin. */
export const WORLD = { west: -3104, east: 2760, north: -2400, south: 2850 } as const;
/** Whether a place lies in the world, `margin` metres from its edge or more. */
export const inWorld = (x: number, z: number, margin = 0): boolean =>
  x >= WORLD.west + margin && x <= WORLD.east - margin && z >= WORLD.north + margin && z <= WORLD.south - margin;
/** One level for the sea, the rivers, ponds and lakes. */
export const WATER_Y = -3;
/** Side of a prop / obstacle chunk (metres). */
export const CHUNK = 64;

export const PLAYER = {
  radius: 0.35,
  height: 1.7,
  /** Ledges up to this height are walked over without jumping. */
  stepHeight: 0.45,
  /** How fast the body rises over such a ledge. */
  stepSpeed: 3,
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
  /** Breath spent per second under water. */
  breathDrain: 1.5,
  climbSpeed: 2.6,
  climbDrain: 4,
  glideSpeed: 9.5,
  glideFall: 2.1,
  glideDrain: 4,
  maxFall: 40,
} as const;
