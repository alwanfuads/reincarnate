import { beforeAll, describe, expect, it } from 'vitest';
import {
  FIXED_DT, GATE, Kind, LAKE, PAGODA, PLAYER, PROP_STRIDE, REEF, WATER_Y, biomeAt, newBiome, inWorld, chunkProps, createPlayerState, createRng,
  heightAt, lerpAngle, slopeAt, stepPlayer, towers, type InputCommand, type PlayerState,
} from '../src/index';
import { Physics } from '../src/physics';

let world: Physics;
const biome = newBiome();
beforeAll(async () => {
  world = await Physics.create();
});

const cmd = (c: Partial<InputCommand> = {}): InputCommand => ({
  moveX: 0, moveY: 0, viewYaw: 0, sprint: false, jump: false, ...c,
});
const run = (s: PlayerState, c: InputCommand, seconds: number, each?: () => void) => {
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
    stepPlayer(s, c, world, FIXED_DT);
    each?.();
  }
};
/** Camera yaw that makes "forward" point from the player to a target. */
const towards = (s: PlayerState, x: number, z: number) => Math.atan2(-(x - s.x), -(z - s.z));
const spawn = (x = 0, z = 0) => createPlayerState(x, z, world);

/** Stands next to a tower on fairly level, dry ground, facing it. */
function atTower(): { s: PlayerState; yaw: number; x: number; z: number; top: number } {
  const t = towers();
  for (let i = 0; i < t.length; i += PROP_STRIDE) {
    const [x, z, r] = [t[i]!, t[i + 2]!, t[i + 3]!];
    if (!inWorld(x, z, 60) || biomeAt(x, z, biome).demon > 0) continue;
    for (let a = 0; a < 6.28; a += 0.5) {
      const px = x + Math.cos(a) * r * 1.35;
      const pz = z + Math.sin(a) * r * 1.35;
      if (slopeAt(px, pz, 4) > 0.15 || heightAt(px, pz) < WATER_Y + 1) continue;
      const s = spawn(px, pz);
      return { s, yaw: towards(s, x, z), x, z, top: t[i + 1]! + t[i + 7]! };
    }
  }
  throw new Error('no suitable tower');
}

describe('walking', () => {
  it('moves forward and right relative to the camera', () => {
    const f = spawn();
    run(f, cmd({ moveY: 1 }), 1);
    expect(f.z).toBeLessThan(-3);
    expect(Math.abs(f.x)).toBeLessThan(0.3); // The ground is not perfectly level.
    const r = spawn();
    run(r, cmd({ moveX: 1 }), 1);
    expect(r.x).toBeGreaterThan(3);
    const turned = spawn();
    run(turned, cmd({ moveY: 1, viewYaw: Math.PI / 2 }), 1);
    expect(turned.x).toBeLessThan(-3);
  });

  it('caps speed for oversized input and survives NaN', () => {
    const s = spawn();
    run(s, cmd({ moveX: 50, moveY: 50 }), 1);
    expect(Math.hypot(s.vx, s.vz)).toBeLessThanOrEqual(PLAYER.walkSpeed + 1e-6);
    run(s, cmd({ moveX: NaN, moveY: NaN, viewYaw: NaN }), 0.5);
    expect([s.x, s.y, s.z, s.yaw].every(Number.isFinite)).toBe(true);
  });

  it('keeps feet on the ground and never flickers into the air on gentle terrain', () => {
    const s = spawn();
    run(s, cmd(), 0.2);
    run(s, cmd({ moveY: 1, viewYaw: Math.PI, sprint: true }), 5, () => {
      expect(s.mode).toBe('ground');
      expect(Math.abs(s.y - heightAt(s.x, s.z))).toBeLessThan(0.25);
    });
  });

  it('stands still without drifting', () => {
    const s = spawn(20, 70);
    run(s, cmd(), 1);
    const { x, y, z } = s;
    run(s, cmd(), 5);
    expect(Math.hypot(s.x - x, s.y - y, s.z - z)).toBeLessThan(0.02);
  });

  it('is stopped by the gate pillars and walks through the middle', () => {
    const blocked = spawn(GATE.x + 2.9, GATE.z + 5);
    run(blocked, cmd({ moveY: 1 }), 2);
    expect(blocked.z).toBeGreaterThan(GATE.z + 0.6);
    const through = spawn(GATE.x, GATE.z + 5);
    run(through, cmd({ moveY: 1 }), 3);
    expect(through.z).toBeLessThan(GATE.z - 3);
  });

  it('walks up the pagoda steps without jumping', () => {
    const s = spawn(PAGODA.x, PAGODA.z + 11);
    run(s, cmd({ moveY: 1 }), 2.5);
    expect(s.y).toBeCloseTo(heightAt(PAGODA.x, PAGODA.z) + 0.7, 1);
  });

  it('cannot pass through trees or rocks', () => {
    let tested = 0;
    for (let c = 0; c < 40 && tested < 12; c++) {
      const p = chunkProps((c % 8) - 4, Math.floor(c / 8) + 1);
      for (let i = 0; i < p.length && tested < 12; i += PROP_STRIDE * 5) {
        const [x, z] = [p[i]!, p[i + 2]!];
        if (slopeAt(x, z, 4) > 0.3 || heightAt(x, z) < WATER_Y + 1 || p[i + 6] === Kind.rock) continue;
        const s = spawn(x + 3, z);
        let closest = Infinity;
        run(s, cmd({ moveY: 1, viewYaw: towards(s, x, z) }), 1.5, () => {
          closest = Math.min(closest, Math.hypot(s.x - x, s.z - z));
        });
        expect(closest).toBeGreaterThan(PLAYER.radius + 0.05);
        tested++;
      }
    }
    expect(tested).toBeGreaterThan(5);
  });
});

describe('jumping and gliding', () => {
  it('jumps once per press and lands', () => {
    const s = spawn();
    run(s, cmd(), 0.2);
    const y = s.y;
    let peak = 0;
    let landings = 0;
    let before = s.mode;
    run(s, cmd({ jump: true }), 3, () => {
      peak = Math.max(peak, s.y - y);
      if (before === 'air' && s.mode === 'ground') landings++;
      before = s.mode;
    });
    expect(peak).toBeGreaterThan(1.2);
    expect(peak).toBeLessThan(2);
    expect(landings).toBe(1);
  });

  it('opens the glider on a second press and falls slowly until released', () => {
    const s = spawn();
    s.y += 60;
    s.mode = 'air';
    s.vy = -5;
    run(s, cmd(), 0.4);
    stepPlayer(s, cmd({ jump: true }), world, FIXED_DT);
    expect(s.mode).toBe('glide');
    run(s, cmd({ moveY: 1 }), 3);
    expect(s.mode).toBe('glide');
    expect(s.vy).toBeGreaterThan(-PLAYER.glideFall - 0.1);
    expect(Math.hypot(s.vx, s.vz)).toBeGreaterThan(8);
    stepPlayer(s, cmd({ jump: true }), world, FIXED_DT);
    expect(s.mode).toBe('air');
  });
});

describe('stamina', () => {
  it('locks sprint after exhaustion until it recovers', () => {
    const s = spawn();
    s.stamina = 1;
    run(s, cmd({ moveX: 1, sprint: true }), 0.4);
    expect(s.exhausted).toBe(true);
    run(s, cmd({ moveX: 1, sprint: true }), 0.4);
    expect(Math.hypot(s.vx, s.vz)).toBeLessThan(PLAYER.walkSpeed + 0.2);
    run(s, cmd(), 1.2);
    expect(s.exhausted).toBe(false);
  });
});

describe('swimming', () => {
  it('floats in the lake, slower than walking', () => {
    const s = spawn(LAKE.x, LAKE.z);
    run(s, cmd({ moveY: 1 }), 3);
    expect(s.mode).toBe('swim');
    expect(s.y).toBeCloseTo(WATER_Y - PLAYER.floatDepth, 1);
    expect(Math.hypot(s.vx, s.vz)).toBeLessThan(PLAYER.walkSpeed * 0.7);
  });

  it('dives while the breath lasts, rises on a jump and comes up when it is spent', () => {
    const s = spawn(REEF.x + 50, REEF.z + 55);
    run(s, cmd({ use: true }), 2);
    expect(s.mode).toBe('swim');
    expect(s.y).toBeLessThan(WATER_Y - 4);
    const deep = s.y;
    run(s, cmd(), 1.5);
    expect(Math.abs(s.y - deep)).toBeLessThan(1.2);
    run(s, cmd({ jump: true }), 5);
    expect(s.y).toBeGreaterThan(WATER_Y - PLAYER.floatDepth - 0.3);
    run(s, cmd({ use: true }), 3);
    s.stamina = 1;
    run(s, cmd(), 10);
    expect(s.y).toBeCloseTo(WATER_Y - PLAYER.floatDepth, 0);
  });

  it('can cross the river and walk out on the other side', () => {
    const s = spawn(140, 30);
    let swam = false;
    run(s, cmd({ moveX: 1 }), 45, () => {
      swam ||= s.mode === 'swim';
    });
    expect(swam).toBe(true);
    expect(s.x).toBeGreaterThan(200);
    expect(s.mode).not.toBe('swim');
  });
});

describe('climbing', () => {
  it('grabs a tower when pushed into it, and climbs up', () => {
    const { s, yaw } = atTower();
    const y = s.y;
    // Long enough to be well up the wall, short of its first ledge.
    run(s, cmd({ moveY: 1, viewYaw: yaw }), 5);
    expect(s.mode).toBe('climb');
    expect(s.y).toBeGreaterThan(y + 6);
    run(s, cmd({ viewYaw: yaw }), 0.3);
    const held = s.y;
    run(s, cmd({ viewYaw: yaw }), 1);
    expect(s.y).toBeCloseTo(held, 1);
  });

  it('leaps off, and cannot instantly re-grab', () => {
    const { s, yaw } = atTower();
    run(s, cmd({ moveY: 1, viewYaw: yaw }), 7);
    expect(s.mode).toBe('climb');
    run(s, cmd({ moveY: 1, viewYaw: yaw, jump: true }), 0.2);
    expect(s.mode).toBe('air');
  });

  it('falls when stamina runs out and ends safely on the ground', () => {
    const { s, yaw } = atTower();
    run(s, cmd({ moveY: 1, viewYaw: yaw }), 6);
    expect(s.mode).toBe('climb');
    s.stamina = 1;
    run(s, cmd({ moveY: 1, viewYaw: yaw }), 1);
    expect(s.mode).not.toBe('climb');
    run(s, cmd(), 5);
    expect(s.y).toBeGreaterThan(heightAt(s.x, s.z) - 0.3);
  });

  it('pulls itself over the edge and stands on top', () => {
    const { s, x, z, top } = atTower();
    let best = -Infinity;
    // Steers at the centre, hopping over small lips like a player would. Stamina is topped up.
    for (let i = 0; i < 60 * 70 && Math.hypot(s.x - x, s.z - z) > 2; i++) {
      s.stamina = 100;
      stepPlayer(s, cmd({ moveY: 1, viewYaw: towards(s, x, z), jump: s.mode === 'ground' && i % 60 === 0 }), world, FIXED_DT);
      best = Math.max(best, s.y);
    }
    expect(best).toBeGreaterThan(top - 6);
    run(s, cmd(), 1);
    expect(s.mode).toBe('ground');
  });
});

describe('long journeys', () => {
  it('stay finite, above ground and in bounds', () => {
    for (const viewYaw of [0, 1.6, 3.1, 4.7]) {
      const s = spawn();
      let i = 0;
      run(s, cmd({ moveY: 1, viewYaw, sprint: true }), 60, () => {
        if (++i % 200 === 0) stepPlayer(s, cmd({ moveY: 1, viewYaw, jump: true }), world, FIXED_DT);
        expect(s.y).toBeGreaterThan(heightAt(s.x, s.z) - 1.01);
      });
      expect(Number.isFinite(s.x + s.y + s.z)).toBe(true);
      expect(inWorld(s.x, s.z, -1e-3)).toBe(true);
      expect(Math.hypot(s.x, s.z)).toBeGreaterThan(80);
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
