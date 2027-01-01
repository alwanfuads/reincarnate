-- The bag, tools and houses of each player, as one document. Kept apart from the journey, so neither can break the other.
create table public.packs (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 65536),
  updated_at timestamptz not null default now()
);

alter table public.packs enable row level security;
revoke all on public.packs from anon, authenticated;
grant select, delete on public.packs to authenticated;
grant insert (user_id, data), update (user_id, data) on public.packs to authenticated;

create policy "read own pack" on public.packs for select to authenticated using ((select auth.uid()) = user_id);
create policy "create own pack" on public.packs for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own pack" on public.packs for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own pack" on public.packs for delete to authenticated using ((select auth.uid()) = user_id);

create trigger touch_pack before insert or update on public.packs for each row execute function public.touch_save();
