import { GARDEN_WALKS, heightAt } from '@reincarnate/shared';
import { describe, expect, it } from 'vitest';
import { FixedStepper } from '../src/core/loop';
import { walkLift } from '../src/world/walk';
import { DynamicResolution, detectQuality, isQualityName } from '../src/core/quality';
import { shapeStick } from '../src/input/stick';

describe('FixedStepper', () => {
  it('runs the same tick count at any frame rate', () => {
    for (const fps of [24, 30, 60, 144]) {
      let n = 0;
      const s = new FixedStepper(1 / 60, 8, () => n++);
      for (let i = 0; i < fps * 10; i++) s.advance(1 / fps);
      expect(Math.abs(n - 600)).toBeLessThanOrEqual(1);
    }
  });

  it('drops the backlog after a long stall', () => {
    let n = 0;
    const s = new FixedStepper(1 / 60, 5, () => n++);
    expect(s.advance(30)).toBe(0);
    expect(n).toBe(5);
    s.advance(1 / 60);
    expect(n).toBe(6);
  });
});

describe('quality', () => {
  const run = (d: DynamicResolution, fps: number, seconds: number) => {
    for (let i = 0; i < fps * seconds; i++) d.update(1 / fps);
  };

  it('lowers resolution under load, never past the floor, then recovers', () => {
    const d = new DynamicResolution(60);
    run(d, 30, 30);
    expect(d.scale).toBeCloseTo(DynamicResolution.MIN);
    run(d, 60, 60);
    expect(d.scale).toBe(1);
  });

  it('backs off when a raise does not hold', () => {
    const d = new DynamicResolution(60);
    let early = 0;
    let late = 0;
    // A device that only reaches 60 FPS at or below 80% resolution.
    for (let t = 0; t < 300; ) {
      const fps = d.scale > 0.85 ? 45 : 60;
      if (d.update(1 / fps)) t < 60 ? early++ : late++;
      t += 1 / fps;
    }
    // Raise attempts get rarer: at most one up/down pair per minute later on.
    expect(early).toBeGreaterThan(4);
    expect(late / 4).toBeLessThanOrEqual(2);
  });

  it('detects presets and validates stored names', () => {
    expect(detectQuality({ touch: true, cores: 4, memory: 3 })).toBe('low');
    expect(detectQuality({ touch: true, cores: 8, memory: undefined })).toBe('medium');
    expect(detectQuality({ touch: false, cores: 12, memory: 8 })).toBe('high');
    expect(isQualityName('toString')).toBe(false);
  });
});

describe('shapeStick', () => {
  it('applies a dead zone and clamps to the unit circle', () => {
    const out = { x: 0, y: 0 };
    shapeStick(3, 0, 60, out);
    expect(out).toEqual({ x: 0, y: 0 });
    shapeStick(300, -300, 60, out);
    expect(Math.hypot(out.x, out.y)).toBeCloseTo(1);
    expect(out.y).toBeGreaterThan(0); // Dragging up means forward.
  });
});

describe('garden walks', () => {
  it('puts feet on the paving, and leaves them alone beside it', () => {
    let sum = 0;
    for (const walk of GARDEN_WALKS) {
      for (const [x, z] of walk) {
        const lift = walkLift(x, heightAt(x, z), z);
        expect(lift).toBeGreaterThanOrEqual(0);
        expect(lift).toBeLessThan(0.3);
        sum += lift;
      }
    }
    // Level with the ground here and there, above it on the whole.
    expect(sum).toBeGreaterThan(1);
    expect(walkLift(9, heightAt(9, -20), -20)).toBe(0);
  });
});
