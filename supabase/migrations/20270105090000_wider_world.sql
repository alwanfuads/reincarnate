-- The world has grown beyond 2 km from its middle.
alter table public.saves drop constraint saves_x_check, drop constraint saves_z_check;
alter table public.saves add constraint saves_x_check check (x between -8192 and 8192), add constraint saves_z_check check (z between -8192 and 8192);
