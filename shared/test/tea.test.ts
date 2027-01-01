import { expect, it } from 'vitest';
import {
  FIXED_DT, PATH, PAVILION, SEATS, TEA_PATH, createPlayerState, decodeInputs, decodeSelf, encodeInputs, encodeSelf, isResting, stepPlayer, type InputCommand, type PlayerState,
} from '../src/index';
import { Physics } from '../src/physics';

const still: InputCommand = { moveX: 0, moveY: 0, viewYaw: 0, sprint: false, jump: false, use: false };
const walk = (s: PlayerState, w: Physics, x: number, z: number, reach = 0.5): number => {
  let t = 0;
  for (; Math.hypot(x - s.x, z - s.z) > reach && t < 15; t += FIXED_DT) stepPlayer(s, { ...still, moveY: 1, viewYaw: Math.atan2(s.x - x, s.z - z) }, w, FIXED_DT);
  return t;
};

it('the tea path leads over the bridge into the pavilion, where one can sit, drink and get up', async () => {
  const w = await Physics.create();
  const s = createPlayerState(16.8, -11, w);
  for (const [x, z] of [...PATH.slice(4, 7), ...TEA_PATH, [PAVILION.x + 1.4, PAVILION.z]] as [number, number][]) expect(walk(s, w, x, z), `${x}, ${z}`).toBeLessThan(15);
  expect(s.y).toBeCloseTo(PAVILION.floor, 1);

  stepPlayer(s, { ...still, use: true }, w, FIXED_DT);
  expect(s.mode).toBe('sit');
  expect(SEATS.some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 1e-4)).toBe(true);
  // A held button is one press.
  stepPlayer(s, { ...still, use: true }, w, FIXED_DT);
  expect(s.ny).toBe(0);
  stepPlayer(s, still, w, FIXED_DT);
  expect(isResting(s)).toBe(true);

  stepPlayer(s, { ...still, use: true }, w, FIXED_DT);
  expect(s.ny).toBeGreaterThan(0);
  expect(isResting(s)).toBe(false);
  for (let t = 0; t < 4.5; t += FIXED_DT) stepPlayer(s, still, w, FIXED_DT);
  expect([s.mode, s.ny]).toEqual(['sit', 0]);

  stepPlayer(s, { ...still, jump: true }, w, FIXED_DT);
  for (let t = 0; t < 1; t += FIXED_DT) stepPlayer(s, still, w, FIXED_DT);
  expect(s.mode).toBe('ground');
  expect(s.y).toBeCloseTo(PAVILION.floor, 1);
  expect(walk(s, w, 8.3, -49.5)).toBeLessThan(15);
}, 20000);

it('sitting survives the trip over the network', () => {
  expect(decodeInputs(encodeInputs(1, 1, [{ ...still, use: true }]))!.list[0]!.use).toBe(true);
  const s = { ...createPlayerState(0, 0, { heightAt: () => 0, waterLevel: -3 }), mode: 'sit' as const, useHeld: true, ny: 0.5 };
  expect(decodeSelf(encodeSelf(1, 1, s))!.state).toMatchObject({ mode: 'sit', useHeld: true, ny: 0.5 });
});
