import { describe, expect, it } from 'vitest';
import {
  FIXED_DT, PLAYER, WORLD_RADIUS, World, createPlayerState, createRng, lerpAngle,
  stepPlayer, type InputCommand, type MovementWorld, type PlayerState,
} from '../src/index';

const flat: MovementWorld = { waterLevel: -Infinity, heightAt: () => 0, obstaclesNear: () => [] };
const cmd = (c: Partial<InputCommand> = {}): InputCommand => ({
  moveX: 0, moveY: 0, viewYaw: 0, sprint: false, jump: false, ...c,
});
const run = (s: PlayerState, c: InputCommand, seconds: number, w = flat) => {
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) stepPlayer(s, c, w, FIXED_DT);
};

describe('stepPlayer', () => {
  it('moves forward and right relative to the camera', () => {
    const f = createPlayerState(0, 0, flat);
    run(f, cmd({ moveY: 1 }), 1);
    expect(f.z).toBeLessThan(-3);
    expect(f.x).toBeCloseTo(0);
    const r = createPlayerState(0, 0, flat);
    run(r, cmd({ moveX: 1 }), 1);
    expect(r.x).toBeGreaterThan(3);
    const turned = createPlayerState(0, 0, flat);
    run(turned, cmd({ moveY: 1, viewYaw: Math.PI / 2 }), 1);
    expect(turned.x).toBeLessThan(-3);
  });

  it('caps speed for diagonal and oversized input', () => {
    const s = createPlayerState(0, 0, flat);
    run(s, cmd({ moveX: 50, moveY: 50 }), 2);
    expect(Math.hypot(s.vx, s.vz)).toBeLessThanOrEqual(PLAYER.walkSpeed + 1e-6);
  });

  it('survives NaN input', () => {
    const s = createPlayerState(0, 0, flat);
    run(s, cmd({ moveX: NaN, moveY: NaN, viewYaw: NaN }), 0.5);
    expect([s.x, s.y, s.z, s.yaw].every(Number.isFinite)).toBe(true);
  });

  it('jumps once and lands', () => {
    const s = createPlayerState(0, 0, flat);
    stepPlayer(s, cmd({ jump: true }), flat, FIXED_DT);
    expect(s.grounded).toBe(false);
    const vy = s.vy;
    stepPlayer(s, cmd({ jump: true }), flat, FIXED_DT);
    expect(s.vy).toBeLessThan(vy);
    run(s, cmd(), 1.5);
    expect(s.grounded).toBe(true);
    expect(s.y).toBe(0);
  });

  it('locks sprint after exhaustion until stamina recovers', () => {
    const s = createPlayerState(0, 0, flat);
    let i = 0;
    while (!s.exhausted && i++ < 2000) stepPlayer(s, cmd({ moveX: 1, sprint: true }), flat, FIXED_DT);
    expect(s.exhausted).toBe(true);
    run(s, cmd({ moveX: 1, sprint: true }), 0.5);
    expect(Math.hypot(s.vx, s.vz)).toBeLessThan(PLAYER.walkSpeed + 0.1);
    run(s, cmd(), 1);
    expect(s.exhausted).toBe(false);
  });

  it('is blocked by obstacles but slides along them', () => {
    const world: MovementWorld = {
      ...flat,
      obstaclesNear: () => [{ x: 0.3, y: 0, z: -5, radius: 1, height: 3 }],
    };
    const s = createPlayerState(0, 0, world);
    let closest = Infinity;
    for (let i = 0; i < 240; i++) {
      stepPlayer(s, cmd({ moveY: 1 }), world, FIXED_DT);
      closest = Math.min(closest, Math.hypot(s.x - 0.3, s.z + 5));
    }
    expect(closest).toBeGreaterThanOrEqual(1 + PLAYER.radius - 1e-6);
    expect(s.z).toBeLessThan(-6);
  });

  it('cannot climb cliffs but walks gentle hills', () => {
    const hill = (slope: number): MovementWorld => ({ ...flat, heightAt: (_x, z) => Math.max(0, -z - 3) * slope });
    const gentle = createPlayerState(0, 0, hill(0.6));
    run(gentle, cmd({ moveY: 1 }), 4, hill(0.6));
    expect(gentle.y).toBeGreaterThan(4);
    const cliff = createPlayerState(0, 0, hill(2.5));
    run(cliff, cmd({ moveY: 1, sprint: true }), 4, hill(2.5));
    expect(cliff.y).toBeLessThan(2.5);
  });

  it('floats in deep water and swims slower than it walks', () => {
    const sea: MovementWorld = { ...flat, waterLevel: 0, heightAt: () => -20 };
    const s = createPlayerState(0, 0, sea);
    run(s, cmd({ moveY: 1 }), 2, sea);
    expect(s.y).toBeCloseTo(-PLAYER.floatDepth);
    expect(Math.hypot(s.vx, s.vz)).toBeLessThan(PLAYER.walkSpeed * 0.7);
  });

  it('stays finite, above ground and in bounds on long walks through the real world', () => {
    const world = new World();
    for (const viewYaw of [0, 1.6, 3.1, 4.7]) {
      const s = createPlayerState(0, 0, world);
      for (let i = 0; i < 60 * 120; i++) {
        stepPlayer(s, cmd({ moveY: 1, viewYaw, sprint: true, jump: i % 90 === 0 }), world, FIXED_DT);
      }
      expect(Number.isFinite(s.x + s.y + s.z)).toBe(true);
      expect(s.y).toBeGreaterThanOrEqual(world.heightAt(s.x, s.z) - 1e-6);
      expect(Math.hypot(s.x, s.z)).toBeLessThanOrEqual(WORLD_RADIUS + 1e-6);
      // Obstacles may cause a detour, but must not trap the player near spawn.
      expect(Math.hypot(s.x, s.z)).toBeGreaterThan(100);
    }
  });
});

describe('math', () => {
  it('has a bounded, repeatable PRNG', () => {
    const a = createRng(1);
    const b = createRng(1);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeLessThan(1);
    }
  });

  it('interpolates angles across the wrap', () => {
    expect(Math.cos(lerpAngle(3.1, -3.1, 0.5))).toBeCloseTo(-1);
  });
});
