-- One name per account, and one account per name, whatever its capitals. Players see only their own row; a name somebody else has is refused by the index.
create table public.usernames (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 16 and name = btrim(name))
);
create unique index usernames_name on public.usernames (lower(name));

alter table public.usernames enable row level security;
revoke all on public.usernames from anon, authenticated;
grant select on public.usernames to authenticated;
grant insert (user_id, name), update (user_id, name) on public.usernames to authenticated;

create policy "read own username" on public.usernames for select to authenticated using ((select auth.uid()) = user_id);
create policy "claim username" on public.usernames for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own username" on public.usernames for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
