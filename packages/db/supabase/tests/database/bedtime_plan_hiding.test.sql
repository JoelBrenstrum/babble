begin;
create extension if not exists pgtap with schema extensions;

select plan(9);
update private.instance_settings set billing_enabled = false;

create function pg_temp.sign_in_as(user_id uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', user_id, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create function pg_temp.sign_out()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'postgres', true);
end;
$$;

update private.instance_settings set signup_mode = 'open';
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
  ('e2000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'admin@hiding.test', '{}', now(), now()),
  ('e2000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'carer@hiding.test', '{}', now(), now()),
  ('e2000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'viewer@hiding.test', '{}', now(), now()),
  ('e2000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'stranger@hiding.test', '{}', now(), now());
insert into public.families (id, name) values
  ('e3000000-0000-0000-0000-00000000000a', 'Roles'),
  ('e3000000-0000-0000-0000-00000000000b', 'Elsewhere');
insert into public.family_members (family_id, user_id, role, display_name) values
  ('e3000000-0000-0000-0000-00000000000a', 'e2000000-0000-0000-0000-00000000000a', 'owner', 'Admin'),
  ('e3000000-0000-0000-0000-00000000000a', 'e2000000-0000-0000-0000-00000000000b', 'caregiver', 'Carer'),
  ('e3000000-0000-0000-0000-00000000000a', 'e2000000-0000-0000-0000-00000000000c', 'viewer', 'Viewer'),
  ('e3000000-0000-0000-0000-00000000000b', 'e2000000-0000-0000-0000-00000000000d', 'owner', 'Stranger');
insert into public.babies (id, family_id, name, birth_date, timezone) values
  ('e4000000-0000-0000-0000-00000000000a', 'e3000000-0000-0000-0000-00000000000a', 'Olivia', '2026-03-01', 'UTC');

create function pg_temp.hidden_until()
returns timestamptz
language sql
as $$
  select bedtime_plan_hidden_until from public.baby_settings
  where baby_id = 'e4000000-0000-0000-0000-00000000000a';
$$;

select col_default_is('public', 'baby_settings', 'wind_down_minutes', '20', 'wind-down starts 20 minutes before bed');
select throws_ok(
  $$update public.baby_settings set wind_down_minutes = 121 where baby_id = 'e4000000-0000-0000-0000-00000000000a'$$,
  '23514', null, 'wind-down is at most two hours'
);

select pg_temp.sign_in_as('e2000000-0000-0000-0000-00000000000b');
select lives_ok(
  $$select public.hide_bedtime_plan('e4000000-0000-0000-0000-00000000000a', now() + interval '1 day')$$,
  'a carer can hide the plan'
);
select is(pg_temp.hidden_until(), now() + interval '1 day', 'the plan is hidden for the family');
select throws_ok(
  $$select public.hide_bedtime_plan('e4000000-0000-0000-0000-00000000000a', now() + interval '4 days')$$,
  '22023', null, 'the plan cannot be hidden for long'
);
select public.hide_bedtime_plan('e4000000-0000-0000-0000-00000000000a');
select is(pg_temp.hidden_until(), null, 'a carer can show the plan again');
select pg_temp.sign_out();

select pg_temp.sign_in_as('e2000000-0000-0000-0000-00000000000c');
select throws_ok(
  $$select public.hide_bedtime_plan('e4000000-0000-0000-0000-00000000000a', now() + interval '1 day')$$,
  '42501', null, 'a viewer cannot hide the plan'
);
select pg_temp.sign_out();

select pg_temp.sign_in_as('e2000000-0000-0000-0000-00000000000d');
select throws_ok(
  $$select public.hide_bedtime_plan('e4000000-0000-0000-0000-00000000000a', now() + interval '1 day')$$,
  '42501', null, 'someone outside the family cannot hide the plan'
);
select pg_temp.sign_out();

select is(
  has_function_privilege('anon', 'public.hide_bedtime_plan(uuid, timestamptz)', 'EXECUTE'),
  false, 'signed-out visitors cannot call it'
);

select * from finish();
rollback;
