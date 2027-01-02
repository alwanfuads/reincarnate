import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { HERO_IDS } from '@reincarnate/shared';
import { beforeAll, describe, expect, it } from 'vitest';

const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const dir = new URL('../migrations/', import.meta.url);
const db = new PGlite();

/** Runs as a visitor of the public API: a logged-in player, or anybody when `who` is null. */
const as = (who: string | null, sql: string) => db.transaction(async (tx) => {
  await tx.query(`select set_config('test.uid', $1, true)`, [who ?? '']);
  await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
  return tx.query<Record<string, unknown>>(sql);
});
const save = (id: string, name = 'Lin', x = 5) => `insert into public.saves (user_id, name, hero, x, z, yaw) values ('${id}', '${name}', 'archer', ${x}, 2, 0)`;

describe('saved journeys', () => {
  beforeAll(async () => {
    // The parts of Supabase the migration relies on, with its generous default grants.
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; grant usage on schema auth, public to anon, authenticated;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      alter default privileges in schema public grant all on tables to anon, authenticated;
      alter default privileges in schema public grant execute on functions to anon, authenticated;
      insert into auth.users values ('${A}'), ('${B}');`);
    for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  });

  it('belong to one player each', async () => {
    await as(A, save(A));
    await as(B, save(B, 'Mei'));
    expect((await as(A, 'select name from public.saves')).rows).toEqual([{ name: 'Lin' }]);
    await expect(as(A, `${save(B)} on conflict (user_id) do update set name = 'x'`)).rejects.toThrow(/row-level security/);
    expect((await as(A, `update public.saves set name = 'x' where user_id = '${B}'`)).affectedRows).toBe(0);
    expect((await as(A, `delete from public.saves where user_id = '${B}'`)).affectedRows).toBe(0);
    await expect(as(A, `update public.saves set user_id = '${B}'`)).rejects.toThrow();
  });

  it('are closed to visitors without an account', async () => {
    await expect(as(null, 'select * from public.saves')).rejects.toThrow(/permission denied/);
    await expect(as(null, save(A))).rejects.toThrow(/permission denied/);
    await expect(as(null, 'select public.delete_account()')).rejects.toThrow(/permission denied/);
  });

  it('refuse nonsense and forged dates', async () => {
    await expect(as(A, `update public.saves set x = 99999`)).rejects.toThrow(/check constraint/);
    await expect(as(A, `update public.saves set x = 'NaN'`)).rejects.toThrow(/check constraint/);
    await expect(as(A, `update public.saves set hero = 'dragon'`)).rejects.toThrow(/check constraint/);
    await expect(as(A, `update public.saves set name = repeat('a', 17)`)).rejects.toThrow(/check constraint/);
    await expect(as(A, `update public.saves set updated_at = '2000-01-01'`)).rejects.toThrow(/permission denied/);
  });

  it('accept every hero', async () => {
    for (const hero of HERO_IDS) expect((await as(A, `update public.saves set hero = '${hero}'`)).affectedRows).toBe(1);
  });

  it('keep a bag of their own for each player', async () => {
    const put = (id: string, data: string) => `insert into public.packs (user_id, data) values ('${id}', '${data}') on conflict (user_id) do update set user_id = excluded.user_id, data = excluded.data`;
    await as(A, put(A, '{"n": 1}'));
    await as(A, put(A, '{"n": 2}'));
    await as(B, put(B, '{"n": 7}'));
    expect((await as(A, 'select data from public.packs')).rows).toEqual([{ data: { n: 2 } }]);
    await expect(as(A, put(B, '{"n": 9}'))).rejects.toThrow(/row-level security/);
    expect((await as(A, `delete from public.packs where user_id = '${B}'`)).affectedRows).toBe(0);
    await expect(as(null, 'select * from public.packs')).rejects.toThrow(/permission denied/);
    await expect(as(A, put(A, '[1]'))).rejects.toThrow(/check constraint/);
    await expect(as(A, put(A, `{"n": "${'x'.repeat(66000)}"}`))).rejects.toThrow(/check constraint/);
    await expect(as(A, `update public.packs set updated_at = '2000-01-01'`)).rejects.toThrow(/permission denied/);
  });

  it('give every name to one player only', async () => {
    const claim = (id: string, name: string) => `insert into public.usernames (user_id, name) values ('${id}', '${name}') on conflict (user_id) do update set user_id = excluded.user_id, name = excluded.name`;
    await as(A, claim(A, 'Lin'));
    await expect(as(B, claim(B, 'lIN'))).rejects.toThrow(/usernames_name/);
    await as(A, claim(A, 'Lin Yue'));
    await as(B, claim(B, 'Lin'));
    expect((await as(B, 'select name from public.usernames')).rows).toEqual([{ name: 'Lin' }]);
    await expect(as(A, claim(B, 'Mei'))).rejects.toThrow(/row-level security/);
    await expect(as(A, claim(A, ' '))).rejects.toThrow(/check constraint/);
    await expect(as(null, 'select * from public.usernames')).rejects.toThrow(/permission denied/);
  });

  it('reach as far as the world', async () => {
    const at = (x: number) => `${save(A, 'Lin', x)} on conflict (user_id) do update set user_id = excluded.user_id, x = excluded.x`;
    await as(A, at(4100));
    await expect(as(A, at(9000))).rejects.toThrow(/saves_x_check/);
  });

  it('can be overwritten by their owner, and vanish with the account', async () => {
    await as(A, `${save(A, 'Lin', 40)} on conflict (user_id) do update set user_id = excluded.user_id, name = excluded.name, x = excluded.x`);
    expect((await as(A, 'select x from public.saves')).rows).toEqual([{ x: 40 }]);
    await as(A, 'select public.delete_account()');
    expect((await db.query('select user_id from public.saves')).rows).toEqual([{ user_id: B }]);
    expect((await db.query('select user_id from public.packs')).rows).toEqual([{ user_id: B }]);
    expect((await db.query('select user_id from public.usernames')).rows).toEqual([{ user_id: B }]);
    expect((await db.query('select id from auth.users')).rows).toEqual([{ id: B }]);
  });
});
