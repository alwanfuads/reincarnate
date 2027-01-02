import { beforeAll, describe, expect, it } from 'vitest';
import {
  BLOOD, BOREAL, CAVE, CHUNK, FIXED_DT, INFERNO, LOTUS, PALACE, PROP_STRIDE, ROPE, SPAN, STAIR, arrival, builtUp, chunkProps, createPlayerState, heightAt, intoSite, lavaAt, outOfSite, ropeAt, spanY,
  stepPlayer, type PlayerState, type Site,
} from '../src/index';
import { Physics } from '../src/physics';

let w: Physics;
beforeAll(async () => { w = await Physics.create(); });
const stand = (s: Site, u: number, v: number, y?: number): PlayerState => {
  const [x, z] = outOfSite(s, u, v);
  const p = createPlayerState(x, z, w);
  return y === undefined ? p : { ...p, y };
};
/** Walks straight to a spot of the site and returns how far short of it one ends. */
const go = (p: PlayerState, s: Site, u: number, v: number, secs: number): number => {
  const [x, z] = outOfSite(s, u, v);
  for (let t = 0; t < secs && Math.hypot(x - p.x, z - p.z) > 0.4; t += FIXED_DT) {
    stepPlayer(p, { moveX: 0, moveY: 1, viewYaw: Math.atan2(p.x - x, p.z - z), sprint: true, jump: false, use: false }, w, FIXED_DT);
  }
  return Math.hypot(x - p.x, z - p.z);
};

describe('the two old realms', () => {
  it('let travellers arrive in front of both palaces', () => {
    for (const [name, site] of [['demon', INFERNO], ['ice', BOREAL]] as const) {
      const [u, v] = intoSite(site, ...arrival(name));
      expect(Math.abs(u), name).toBeLessThan(8);
      expect(v, name).toBeGreaterThan(100);
    }
  });

  it('can be walked: street, bridge over the lava, and the steps of the demon palace', () => {
    const p = stand(INFERNO, 0, 120);
    expect(go(p, INFERNO, 0, 74, 25)).toBeLessThan(0.5);
    expect(go(p, INFERNO, 0, 56.5, 10)).toBeLessThan(0.5);
    expect(Math.abs(p.y - spanY(56.5))).toBeLessThan(0.4);
    expect(lavaAt(p.x, p.z)).toBeGreaterThan(0.8);
    expect(go(p, INFERNO, 0, 36, 10)).toBeLessThan(0.5);
    expect(go(p, INFERNO, 0, PALACE.inferno.d + 1.5, 12)).toBeLessThan(0.5);
    expect(p.y - INFERNO.y).toBeCloseTo(PALACE.inferno.base, 0);
  });

  it('can be walked: the long stair of the ice, and into its cave', () => {
    const p = stand(BOREAL, 0, STAIR.v1 + 4);
    expect(go(p, BOREAL, 0, 28, 40)).toBeLessThan(0.5);
    expect(Math.abs(p.y - BOREAL.y)).toBeLessThan(0.4);
    expect(go(p, BOREAL, 0, PALACE.boreal.d + 1.5, 12)).toBeLessThan(0.5);
    const q = stand(BOREAL, CAVE.u - CAVE.r - 1, CAVE.v);
    expect(go(q, BOREAL, CAVE.u, CAVE.v, 10)).toBeLessThan(0.5);
    // Its walls hold everywhere but at the mouth.
    expect(go(q, BOREAL, CAVE.u + CAVE.r * 2, CAVE.v, 4)).toBeGreaterThan(5);
  });

  it('hang a bridge between the islands that carries people', () => {
    for (const t of [0.1, 0.5, 0.9]) {
      const [x, y, z] = ropeAt(t);
      const p = { ...createPlayerState(x, z, w), y: y + 0.3 };
      for (let k = 0; k < 1; k += FIXED_DT) stepPlayer(p, { moveX: 0, moveY: 0, viewYaw: 0, sprint: false, jump: false, use: false }, w, FIXED_DT);
      expect(Math.abs(p.y - y), `${t} of ${ROPE.n}`).toBeLessThan(0.7);
    }
  });

  it('keep ways, houses and waters clear, and hold still water above dry hollows', () => {
    for (const s of [INFERNO, BOREAL]) {
      const [cx, cz] = [Math.floor(s.x / CHUNK), Math.floor(s.z / CHUNK)];
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
        const p = chunkProps(cx + i, cz + j);
        for (let k = 0; k < p.length; k += PROP_STRIDE) expect(builtUp(p[k]!, p[k + 2]!), `${p[k]}, ${p[k + 2]} kind ${p[k + 6]}`).toBe(false);
      }
    }
    for (const m of [BLOOD, LOTUS]) {
      expect(heightAt(...outOfSite(m.site, m.u, m.v))).toBeCloseTo(m.y - m.deep, 1);
      expect(heightAt(...outOfSite(m.site, m.u, m.v))).toBeGreaterThan(-3);
    }
    expect(SPAN.v1).toBeGreaterThan(SPAN.v0);
  });
});
