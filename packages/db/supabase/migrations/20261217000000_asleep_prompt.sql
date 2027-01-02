alter table public.baby_settings
  add column asleep_prompt_enabled boolean not null default true;

grant update (asleep_prompt_enabled) on public.baby_settings to authenticated;
