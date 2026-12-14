begin;
create extension if not exists pgtap with schema extensions;

select plan(3);
update private.instance_settings set billing_enabled = false;

select col_not_null('public', 'baby_settings', 'bedtime_plan_enabled', 'the bedtime plan choice is always set');
select col_default_is('public', 'baby_settings', 'bedtime_plan_enabled', 'true', 'the bedtime plan shows by default');
select ok(
  has_column_privilege('authenticated', 'public.baby_settings', 'bedtime_plan_enabled', 'UPDATE'),
  'family members can turn the bedtime plan off'
);

select * from finish();
rollback;
