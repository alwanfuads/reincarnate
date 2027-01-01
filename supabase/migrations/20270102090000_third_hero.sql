-- Fern Willow joins: her journeys can be saved too.
alter table public.saves drop constraint saves_hero_check;
alter table public.saves add constraint saves_hero_check check (hero in ('swordswoman', 'archer', 'wanderer'));
