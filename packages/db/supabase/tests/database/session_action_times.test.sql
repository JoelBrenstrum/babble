begin;
create extension if not exists pgtap with schema extensions;

select plan(9);
update private.instance_settings set billing_enabled = false, signup_mode = 'open';

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values ('91000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'action-times@example.com', '{}', now(), now());
insert into public.families (id, name) values ('91000000-0000-0000-0000-000000000002', 'Testers');
insert into public.family_members (family_id, user_id, role, display_name)
values ('91000000-0000-0000-0000-000000000002', '91000000-0000-0000-0000-000000000001', 'owner', 'Parent');
insert into public.babies (id, family_id, name, birth_date, timezone)
values ('91000000-0000-0000-0000-000000000003', '91000000-0000-0000-0000-000000000002', 'Baby', '2026-09-26', 'UTC');

select set_config('request.jwt.claims',
  '{"sub":"91000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select set_config('role', 'authenticated', true);

create temp table feed on commit drop as
  select public.start_session('91000000-0000-0000-0000-000000000003', 'breast_feed', 'left', now() - interval '20 minutes') as id;
create temp view stretches as
  select side, started_at, ended_at from public.timed_segments where event_id = (select id from feed);

select public.switch_side((select id from feed), 'right', now() - interval '15 minutes');
select results_eq(
  $$ select ended_at from stretches where side = 'left' $$,
  $$ select now() - interval '15 minutes' $$, 'a switch closes the old side when it was tapped');
select results_eq(
  $$ select started_at from stretches where side = 'right' $$,
  $$ select now() - interval '15 minutes' $$, 'a switch opens the new side when it was tapped');

select public.pause_session((select id from feed), now() - interval '10 minutes');
select results_eq(
  $$ select ended_at from stretches where side = 'right' $$,
  $$ select now() - interval '10 minutes' $$, 'a pause counts from when it was tapped');

select public.resume_session((select id from feed), 'left', now() - interval '12 minutes');
select results_eq(
  $$ select started_at from stretches where ended_at is null $$,
  $$ select now() - interval '10 minutes' $$, 'a resume cannot start before the pause');

select public.pause_session((select id from feed), now() - interval '1 hour');
select is(
  (select count(*)::int from stretches where ended_at < started_at), 0,
  'a pause cannot end a side before it started');

select public.resume_session((select id from feed), 'right', now() + interval '1 hour');
select results_eq(
  $$ select started_at from stretches where ended_at is null $$,
  $$ select now() $$, 'a resume cannot be in the future');

select public.pause_session((select id from feed));
select is(
  (select count(*)::int from stretches where ended_at is null), 0, 'a pause without a time still works');

select public.resume_session((select id from feed), 'left', now() - interval '1 hour');
select public.switch_side((select id from feed), 'right', now() - interval '1 hour');
select public.pause_session((select id from feed), now());
select public.resume_session((select id from feed));
select is(
  (select side::text from stretches where ended_at is null), 'right',
  'resuming keeps the last side even when its switch was moved to the start of the side before');

select ok(
  not has_function_privilege('anon', 'public.pause_session(uuid, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.resume_session(uuid, public.side, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.switch_side(uuid, public.side, timestamptz)', 'execute'),
  'signed-out callers cannot control sessions');

select * from finish();
rollback;
