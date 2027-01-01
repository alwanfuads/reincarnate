import { describe, expect, it } from 'vitest';
import { changed, parse, readJourney } from '../src/net/journey';

const good = { name: 'Lin', hero: 'archer', x: 10, z: -20, yaw: 1 } as const;

describe('journey', () => {
  it('survives being stored', () => {
    expect(readJourney(parse(JSON.stringify(good)))).toEqual(good);
  });
  it('rejects damaged data', () => {
    for (const bad of [null, 3, {}, { ...good, hero: 'dragon' }, { ...good, x: '10' }, { ...good, z: NaN }, { ...good, x: 1e6 }]) expect(readJourney(bad)).toBeNull();
    expect(parse('{')).toBeNull();
    expect(parse(null)).toBeNull();
  });
  it('is only written again after a real change', () => {
    expect(changed(null, good)).toBe(true);
    expect(changed(good, { ...good, x: 10.4, yaw: 3 })).toBe(false);
    expect(changed(good, { ...good, x: 12 })).toBe(true);
    expect(changed(good, { ...good, hero: 'swordswoman' })).toBe(true);
  });
});
