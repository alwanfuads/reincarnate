import { describe, expect, it } from 'vitest';
import { HERO_IDS, LEVEL_GIFT, OFFERS, blowOf, buy, expFor, fallHurt, hits, learn, maxHp, newPack, rankOf, readPack, recover, sell } from '../src/index';

describe('growing', () => {
  it('goes up one level at a time and never down', () => {
    expect(rankOf(0)).toMatchObject({ level: 1, into: 0 });
    expect(rankOf(expFor(1) - 1).level).toBe(1);
    expect(rankOf(expFor(1)).level).toBe(2);
    let last = 1;
    for (let e = 0; e < 60000; e += 97) {
      const r = rankOf(e);
      expect(r.level).toBeGreaterThanOrEqual(last);
      expect(r.into).toBeLessThanOrEqual(r.need);
      last = r.level;
    }
  });

  it('brings gold, diamonds and full strength', () => {
    const p = newPack();
    const { gold, gems } = p;
    p.hp = 5;
    expect(learn(p, expFor(1) + expFor(2))).toBe(2);
    expect([p.gold - gold, p.gems - gems, p.hp]).toEqual([LEVEL_GIFT.gold * 2, LEVEL_GIFT.gems * 2, maxHp(3)]);
    expect(learn(p, 1)).toBe(0);
  });

  it('forgives jumps, not cliffs, and hunger does not kill', () => {
    expect(fallHurt(9)).toBe(0);
    expect(fallHurt(25)).toBeGreaterThan(20);
    const p = newPack();
    for (let i = 0; i < 10000; i++) recover(p, 1, true);
    expect(p.hp).toBeCloseTo(maxHp(1) * 0.25);
  });
});

describe('the shop', () => {
  it('never gives anything away', () => {
    for (const o of OFFERS) {
      const p = newPack();
      p.gold = p.gems = 0;
      expect(buy(p, o, 99)).toBe('costs');
      expect(p.items).toEqual(newPack().items);
      p.gold = o.gold ?? 0;
      p.gems = o.gems ?? 0;
      expect(buy(p, o, 99)).toBeNull();
      expect(p.gems).toBe(0);
      // Selling things back must not earn more than they cost.
      if (o.item !== 'gold' && o.gold) expect(sell(p, o.item, o.count)).toBeLessThan(o.gold);
    }
  });

  it('keeps the money when the bag is full, and sells only what is there', () => {
    const p = newPack();
    p.gold = 1000;
    p.items.peach = 99;
    expect(buy(p, OFFERS.find((o) => o.item === 'peach')!, 99)).toBe('full');
    expect(p.gold).toBe(1000);
    expect(sell(p, 'wood', 5)).toBe(0);
    sell(p, 'peach', 500);
    expect(p.items.peach).toBeUndefined();
  });

  it('gives packs from before there was money a start', () => {
    const { gold, gems, exp, hp, mp, ...old } = newPack();
    expect(readPack(JSON.parse(JSON.stringify(old)))).toMatchObject({ gold, gems, exp, hp, mp });
  });
});

describe('duels', () => {
  it('land in front, in reach, and not behind', () => {
    for (const hero of HERO_IDS) {
      const b = blowOf(hero, 'strike1')!;
      const me = { x: 0, y: 0, z: 0, yaw: 0 };
      expect(hits(b, me, { x: 0, y: 0, z: 2, yaw: 0 })).toBe(true);
      expect(hits(b, me, { x: 0, y: 0, z: -2, yaw: 0 })).toBe(false);
      expect(hits(b, me, { x: 0, y: 0, z: 25, yaw: 0 })).toBe(false);
      expect(hits(b, me, { x: 0, y: 6, z: 2, yaw: 0 })).toBe(false);
    }
  });
});
