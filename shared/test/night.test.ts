import { describe, expect, it } from 'vitest';
import {
  DAY_LENGTH, FORGED, FOE, FOES, GEAR, RECIPES, STORIES, biomeAt, canEnchant, crowd, enchant, equip, foeHp, guard, heightAt, hourAt, isNight, make, newBiome, newPack, orbsFor, readPack, relicIn, repair, spoils, strength, wearDown, weatherAt, WATER_Y,
} from '../src/index';

describe('heaven', () => {
  it('runs ten times as fast as the real clock, the same for everybody', () => {
    expect(DAY_LENGTH).toBe(8640);
    expect(hourAt(0)).toBe(0);
    expect(hourAt(4320)).toBeCloseTo(0.5);
    // One real hour is ten hours here.
    expect(((hourAt(1.8e9 + 3600) - hourAt(1.8e9) + 1) % 1) * 24).toBeCloseTo(10);
    expect([0.1, 0.3, 0.5, 0.7, 0.9].map(isNight)).toEqual([true, false, false, false, true]);
  });
  it('draws weather by lot, without jumps', () => {
    let wet = 0;
    let clear = 0;
    let last = weatherAt(1.8e9);
    for (let t = 0; t < 400_000; t += 10) {
      const w = weatherAt(1.8e9 + t);
      expect(Math.abs(w.cloud - last.cloud) + Math.abs(w.rain - last.rain)).toBeLessThan(0.25);
      if (w.rain > 0.3) wet++;
      if (w.cloud < 0.4) clear++;
      last = w;
    }
    expect(wet / 40_000).toBeGreaterThan(0.08);
    expect(wet / 40_000).toBeLessThan(0.35);
    expect(clear / 40_000).toBeGreaterThan(0.3);
  });
});

describe('foes and orbs', () => {
  it('leave orbs, and grow with whoever they meet', () => {
    for (const id of FOES) {
      const orbs = Array.from({ length: 2000 }, (_, n) => spoils(id, n).orb).reduce((a, b) => a + b, 0) / 2000;
      expect(orbs).toBeCloseTo(FOE[id].orb, 1);
      expect(foeHp(id, 20)).toBeGreaterThan(foeHp(id, 1) * 3);
    }
    expect(crowd(1, false)).toBe(1);
    expect(crowd(99, true)).toBe(6);
  });
  it('a forged weapon helps until it breaks, and an orb mends it', () => {
    const p = newPack();
    p.items = { iron: 20, plank: 5, straw: 10, orb: 20 };
    const bare = strength(p);
    expect(make(p, RECIPES.find((r) => r.make === 'ironblade')!, ['anvil'])).toBe(true);
    expect(make(p, RECIPES.find((r) => r.make === 'ironmail')!, ['anvil'])).toBe(true);
    expect([p.weapon, p.armor]).toEqual(['ironblade', 'ironmail']);
    expect(strength(p)).toBeGreaterThan(bare * 1.3);
    expect(guard(p)).toBeGreaterThan(0.1);
    let blows = 0;
    while (!wearDown(p, 'weapon')) blows++;
    expect(blows + 1).toBe(FORGED.ironblade.lasts);
    expect(strength(p)).toBe(bare);
    expect(repair(p, 'ironblade')).toBe(true);
    expect(repair(p, 'ironblade')).toBe(false);
    expect(p.items.orb).toBe(19);
    const before = strength(p);
    expect(enchant(p, 'ironblade')).toBe(true);
    expect(p.items.orb).toBe(19 - orbsFor(0));
    expect(strength(p)).toBeGreaterThan(before);
    equip(p, 'ironblade');
    expect(p.weapon).toBeNull();
    p.items.orb = 1;
    expect(canEnchant(p, 'ironblade')).toBe(false);
  });
  it('keeps gear in storage and refuses nonsense', () => {
    const p = newPack();
    p.gear = { iceblade: { wear: 12, level: 3 } };
    p.weapon = 'iceblade';
    p.read = [3, 9];
    const back = readPack(JSON.parse(JSON.stringify(p)))!;
    expect([back.gear, back.weapon, back.armor, back.read]).toEqual([p.gear, 'iceblade', null, [3, 9]]);
    const bad = readPack({ ...p, gear: { iceblade: { wear: 1e9, level: 99 }, sword: 1 }, weapon: 'icemail', read: ['x', -1, 3, 3] })!;
    expect([bad.gear, bad.weapon, bad.read]).toEqual([{ iceblade: { wear: FORGED.iceblade.lasts, level: 5 } }, null, [3]]);
    expect(GEAR.every((id) => RECIPES.some((r) => r.make === id))).toBe(true);
  });
});

describe('relics', () => {
  it('puts inscriptions everywhere, most of them in the dead lands, each with a story of its place', () => {
    const count = { demon: 0, ice: 0, world: 0 };
    const b = newBiome();
    for (let i = -49; i < 44; i++) for (let j = -38; j < 45; j++) {
      const r = relicIn(i, j);
      if (r?.kind !== 'stele') continue;
      biomeAt(r.x, r.z, b);
      const where = b.demon > 0.5 ? 'demon' : b.ice > 0.5 ? 'ice' : 'world';
      count[where]++;
      const [from, many] = STORIES[where];
      expect(r.story).toBeGreaterThanOrEqual(from);
      expect(r.story).toBeLessThan(from + many);
      expect(heightAt(r.x, r.z)).toBeGreaterThan(WATER_Y);
    }
    expect(count.demon).toBeGreaterThan(15);
    expect(count.ice).toBeGreaterThan(15);
    expect(count.world).toBeGreaterThan(30);
  });
});
