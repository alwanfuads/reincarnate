-- Bai Ye and Ling Xi join.
alter table public.saves drop constraint saves_hero_check;
alter table public.saves add constraint saves_hero_check check (hero in ('swordswoman', 'swordsman', 'archer', 'wanderer', 'priestess'));
