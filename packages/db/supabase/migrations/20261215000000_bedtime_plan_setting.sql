alter table public.baby_settings add column bedtime_plan_enabled boolean not null default true;

grant update (bedtime_plan_enabled) on public.baby_settings to authenticated;
