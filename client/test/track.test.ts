import { describe, expect, it } from 'vitest';
import { ServerClock, Track, type Sample } from '../src/net/track';

const at = (t: number, x: number): Sample => ({ t, x, y: 0, z: 0, yaw: 0, mode: 'ground', lean: 0 });

describe('Track', () => {
  it('moves evenly between updates', () => {
    const k = new Track(at(0, 0));
    k.push(at(50, 1));
    k.push(at(100, 2));
    k.read(75);
    expect(k.now.x).toBeCloseTo(1.5);
    expect(k.now.vx).toBeCloseTo(20);
  });
  it('coasts briefly, then stops', () => {
    const k = new Track(at(0, 0));
    k.push(at(50, 1));
    k.read(100);
    expect(k.now.x).toBeCloseTo(2);
    k.read(5000);
    expect(k.now.x).toBeLessThan(4);
    expect(k.now.vx).toBe(0);
  });
  it('does not slide across the map when somebody travels', () => {
    const k = new Track(at(0, 0));
    k.push(at(50, 600));
    k.read(25);
    expect(k.now.x).toBe(0);
    k.read(50);
    expect(k.now.x).toBe(600);
  });
  it('ignores updates that arrive out of order', () => {
    const k = new Track(at(100, 5));
    k.push(at(50, 1));
    k.read(100);
    expect(k.now.x).toBe(5);
  });
});

describe('ServerClock', () => {
  it('trusts the quickest message', () => {
    const c = new ServerClock();
    c.note(0, 1080);
    c.note(50, 1090);
    c.note(100, 1230);
    expect(c.at(1140)).toBeGreaterThan(90);
    expect(c.at(1140)).toBeLessThanOrEqual(100);
  });
});
