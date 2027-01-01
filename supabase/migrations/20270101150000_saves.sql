-- One saved journey per player. Row level security is the only guard: the key in the website is public.
create table public.saves (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 16),
  hero text not null check (hero in ('swordswoman', 'archer')),
  x real not null check (x between -2048 and 2048),
  z real not null check (z between -2048 and 2048),
  yaw real not null check (yaw between -100 and 100),
  updated_at timestamptz not null default now()
);

alter table public.saves enable row level security;
revoke all on public.saves from anon, authenticated;
-- updated_at is left out: only the trigger below sets it.
grant select, delete on public.saves to authenticated;
grant insert (user_id, name, hero, x, z, yaw), update (user_id, name, hero, x, z, yaw) on public.saves to authenticated;

create policy "read own save" on public.saves for select to authenticated using ((select auth.uid()) = user_id);
create policy "create own save" on public.saves for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own save" on public.saves for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own save" on public.saves for delete to authenticated using ((select auth.uid()) = user_id);

create function public.touch_save() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.touch_save() from public, anon, authenticated;
create trigger touch_save before insert or update on public.saves for each row execute function public.touch_save();

-- Players may erase their account; the save goes with it.
create function public.delete_account() returns void language sql security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
