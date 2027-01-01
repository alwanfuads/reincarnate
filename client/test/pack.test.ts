import { give, newPack } from '@reincarnate/shared';
import { describe, expect, it } from 'vitest';
import { readKept, reconcile } from '../src/net/pack';

const bag = (wood: number, n: number) => {
  const p = newPack();
  give(p, 'wood', wood);
  p.n = n;
  return p;
};

describe('the bag after logging in', () => {
  it('takes what a guest gathered to an account without a bag', () => {
    expect(reconcile({ owner: null, pack: bag(5, 9) }, 'a', null).items.wood).toBe(5);
    expect(reconcile(null, 'a', null)).toEqual(newPack());
  });

  it('never lets a guest or a stranger overwrite an account', () => {
    expect(reconcile({ owner: null, pack: bag(5, 99) }, 'a', bag(7, 3)).items.wood).toBe(7);
    expect(reconcile({ owner: 'b', pack: bag(5, 99) }, 'a', bag(7, 3)).items.wood).toBe(7);
    expect(reconcile({ owner: 'b', pack: bag(5, 99) }, 'a', null)).toEqual(newPack());
  });

  it('keeps the newer of two copies', () => {
    expect(reconcile({ owner: 'a', pack: bag(5, 9) }, 'a', bag(7, 3)).items.wood).toBe(5);
    expect(reconcile({ owner: 'a', pack: bag(5, 2) }, 'a', bag(7, 3)).items.wood).toBe(7);
  });

  it('reads only what it wrote', () => {
    const kept = { owner: 'a', pack: bag(5, 9) };
    expect(readKept(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
    for (const bad of [null, 4, {}, { owner: 3, pack: newPack() }, { owner: null, pack: {} }]) expect(readKept(bad)).toBeNull();
  });
});
