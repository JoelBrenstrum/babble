drop function if exists public.pause_session(uuid);
drop function if exists public.resume_session(uuid, public.side);
drop function if exists public.switch_side(uuid, public.side);

create or replace function public.pause_session(target_event_id uuid, pause_at timestamptz default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_session public.events := private.lock_running_session(target_event_id);
  pauses timestamptz := least(coalesce(pause_at, now()), now());
begin
  if current_session.ended_at is not null then
    raise exception 'This session has already finished' using errcode = '22023';
  end if;
  if current_session.type = 'sleep'
     and not exists (select 1 from public.timed_segments where event_id = current_session.id) then
    insert into public.timed_segments (event_id, side, started_at, ended_at)
    values (current_session.id, null, current_session.started_at, greatest(current_session.started_at, pauses));
  end if;
  update public.timed_segments
  set ended_at = greatest(started_at, pauses)
  where event_id = current_session.id and ended_at is null;
  insert into public.session_details as d (event_id, state) values (current_session.id, 'paused')
  on conflict on constraint session_details_pkey do update set state = 'paused';
  update public.events set updated_at = now() where id = current_session.id;
end;
$$;

create or replace function public.resume_session(
  target_event_id uuid,
  resume_side public.side default null,
  resume_at timestamptz default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_session public.events := private.lock_running_session(target_event_id);
  last_side public.side;
  earliest timestamptz;
begin
  if current_session.ended_at is not null then
    raise exception 'This session has already finished' using errcode = '22023';
  end if;
  if exists (select 1 from public.timed_segments where event_id = current_session.id and ended_at is null)
     or not exists (select 1 from public.timed_segments where event_id = current_session.id) then
    return;
  end if;
  select side into last_side from public.timed_segments where event_id = current_session.id order by started_at desc limit 1;
  -- Two segments with the same start have no order, and clients only compare to the millisecond.
  select greatest(max(ended_at), max(started_at) + interval '1 millisecond') into earliest
  from public.timed_segments where event_id = current_session.id;
  insert into public.timed_segments (event_id, side, started_at)
  values (
    current_session.id,
    case when current_session.type = 'sleep' then null else coalesce(resume_side, last_side, 'left') end,
    greatest(earliest, least(coalesce(resume_at, now()), now()))
  );
  update public.session_details set state = 'running' where event_id = current_session.id;
  update public.events set updated_at = now() where id = current_session.id;
end;
$$;

create or replace function public.switch_side(
  target_event_id uuid,
  new_side public.side,
  switch_at timestamptz default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_session public.events := private.lock_running_session(target_event_id);
  open_side public.side;
  switches timestamptz;
begin
  if current_session.ended_at is not null then
    raise exception 'This session has already finished' using errcode = '22023';
  end if;
  if current_session.type = 'sleep' then
    raise exception 'Naps don''t have sides' using errcode = '22023';
  end if;
  select side into open_side from public.timed_segments where event_id = current_session.id and ended_at is null;
  if open_side = new_side then
    return;
  end if;
  select greatest(
    max(ended_at),
    max(started_at) + interval '1 millisecond',
    least(coalesce(switch_at, now()), now())
  ) into switches
  from public.timed_segments where event_id = current_session.id;
  update public.timed_segments set ended_at = switches where event_id = current_session.id and ended_at is null;
  insert into public.timed_segments (event_id, side, started_at) values (current_session.id, new_side, switches);
  update public.session_details set state = 'running' where event_id = current_session.id;
  update public.events set updated_at = now() where id = current_session.id;
end;
$$;

revoke execute on function
  public.pause_session(uuid, timestamptz),
  public.resume_session(uuid, public.side, timestamptz),
  public.switch_side(uuid, public.side, timestamptz)
from public, anon;
grant execute on function
  public.pause_session(uuid, timestamptz),
  public.resume_session(uuid, public.side, timestamptz),
  public.switch_side(uuid, public.side, timestamptz)
to authenticated, service_role;
