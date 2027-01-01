import { newPack, readPack, type Pack } from '@reincarnate/shared';

/** The bag as this device keeps it, with the account it belongs to. */
export interface Kept { owner: string | null; pack: Pack }

export function readKept(v: unknown): Kept | null {
  if (typeof v !== 'object' || v === null) return null;
  const { owner, pack } = v as Record<string, unknown>;
  const p = readPack(pack);
  return p && (owner === null || typeof owner === 'string') ? { owner, pack: p } : null;
}

/**
 * Which bag counts after somebody logged in. Two copies of the same player: the one that changed more often.
 * What a guest gathered goes to the first account without a bag; another account's bag is never mixed in.
 */
export function reconcile(here: Kept | null, user: string, there: Pack | null): Pack {
  const mine = here && (here.owner === user || here.owner === null) ? here : null;
  if (!there) return mine?.pack ?? newPack();
  return mine?.owner === user && mine.pack.n > there.n ? mine.pack : there;
}
