import { readFileSync } from 'node:fs';
import { HERO_IDS, MOVE_IDS, actOf, packAct } from '@reincarnate/shared';
import { describe, expect, it } from 'vitest';
import cues from '../src/combat/cues.json';
import effects from '../src/combat/effects.json';
import { MOVES } from '../src/combat/moves';

/** Reads the animations of a GLB: names, lengths, and what they move. */
function clips(hero: string) {
  const b = readFileSync(new URL(`../public/moves/${hero}.glb`, import.meta.url));
  const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as {
    animations: { name: string; samplers: { input: number }[] }[]; accessors: { max?: number[] }[];
  };
  return new Map(j.animations.map((a) => [a.name, Math.max(...a.samplers.map((s) => j.accessors[s.input]!.max![0]!))]));
}

describe('moves', () => {
  it('fit into one byte, and repeat as something new', () => {
    MOVE_IDS.forEach((id, i) => {
      let act = 0;
      for (let n = 0; n < 40; n++) {
        const next = packAct(i, act);
        expect(next).not.toBe(act);
        expect(next).toBeLessThan(256);
        expect(actOf(next)).toBe(id);
        act = next;
      }
    });
    expect(actOf(0)).toBeUndefined();
  });

  for (const hero of HERO_IDS) {
    it(`${hero} has a clip for each, and everything happens before it ends`, () => {
      const have = clips(hero);
      for (const id of MOVE_IDS) {
        const length = have.get(id);
        expect(length, id).toBeDefined();
        const m = MOVES[hero][id];
        expect(m.free, id).toBeLessThanOrEqual(length!);
        for (const e of m.events) {
          expect(e.at, `${id} ${e.do}`).toBeLessThan(length! - 0.25);
          if (e.do === 'say') expect(cues[hero].some((c) => c.group === e.group), e.group).toBe(true);
          if (e.do === 'sound') expect(Object.keys(effects).some((k) => k.replace(/-\d$/, '') === e.sound), e.sound).toBe(true);
        }
      }
      for (const g of ['pat', 'hand', 'touch', 'tease']) expect(cues[hero].some((c) => c.group === g), g).toBe(true);
    });
  }
});
