alter table public.baby_settings
  add column bedtime_plan_hidden_until timestamptz,
  add column wind_down_minutes smallint not null default 20 check (wind_down_minutes between 0 and 120);

grant update (wind_down_minutes) on public.baby_settings to authenticated;

-- Only admins may update baby settings, but any carer who logs can hide the plan for a day.
create function public.hide_bedtime_plan(target_baby_id uuid, hidden_until timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if target_baby_id is null or target_baby_id not in (select private.my_editor_baby_ids()) then
    raise exception 'You cannot change this plan' using errcode = '42501';
  end if;
  if hidden_until > now() + interval '3 days' then
    raise exception 'The plan can only be hidden until tomorrow' using errcode = '22023';
  end if;
  update public.baby_settings set bedtime_plan_hidden_until = hidden_until where baby_id = target_baby_id;
end;
$$;
revoke execute on function public.hide_bedtime_plan from public, anon;
grant execute on function public.hide_bedtime_plan to authenticated;
