import { describe, expect, it } from 'vitest';
import {
  FIXED_DT, PLAYER, WORLD_RADIUS, createObstacles, createPlayerState, createRng, heightAt, lerpAngle,
  stepPlayer, type InputCommand, type MovementWorld, type PlayerState,
} from '../src/index';

const flat: MovementWorld = { heightAt: () => 0, obstacles: [] };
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
    const world: MovementWorld = { heightAt: () => 0, obstacles: [{ x: 0.3, z: -5, radius: 1, height: 3 }] };
    const s = createPlayerState(0, 0, world);
    let closest = Infinity;
    for (let i = 0; i < 240; i++) {
      stepPlayer(s, cmd({ moveY: 1 }), world, FIXED_DT);
      closest = Math.min(closest, Math.hypot(s.x - 0.3, s.z + 5));
    }
    expect(closest).toBeGreaterThanOrEqual(1 + PLAYER.radius - 1e-6);
    expect(s.z).toBeLessThan(-6);
  });

  it('keeps feet on real terrain and inside the world', () => {
    const world: MovementWorld = { heightAt, obstacles: [] };
    const s = createPlayerState(0, 0, world);
    for (let i = 0; i < 60 * 60; i++) {
      stepPlayer(s, cmd({ moveY: 1, viewYaw: 0.7 }), world, FIXED_DT);
      expect(s.grounded).toBe(true);
    }
    expect(Math.hypot(s.x, s.z)).toBeLessThanOrEqual(WORLD_RADIUS + 1e-6);
  });
});

describe('determinism and math', () => {
  it('keeps terrain low enough to see the mountains beyond it', () => {
    for (let r = 0; r <= WORLD_RADIUS * 2; r += 5) {
      for (let a = 0; a < 6.28; a += 0.2) {
        expect(Math.abs(heightAt(Math.cos(a) * r, Math.sin(a) * r))).toBeLessThan(12);
      }
    }
  });

  it('generates the same world from the same seed', () => {
    expect(createObstacles(20, 7)).toEqual(createObstacles(20, 7));
    expect(createObstacles(20, 7)).not.toEqual(createObstacles(20, 8));
    const r = createRng(1);
    for (let i = 0; i < 100; i++) expect(r()).toBeLessThan(1);
  });

  it('interpolates angles across the wrap', () => {
    expect(Math.cos(lerpAngle(3.1, -3.1, 0.5))).toBeCloseTo(-1);
  });
});
