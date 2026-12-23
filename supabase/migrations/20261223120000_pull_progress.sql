-- Incremental reads of the progress sync. A device sends the cursor of its
-- last read and gets what the server stored since, instead of everything.
--
-- A row is stamped when its transaction begins and can be seen only once it
-- commits, so rows show up out of order: one stamped earlier may appear after
-- a later one was read. The cursor therefore stays ten minutes behind the
-- read, far longer than any write takes (the Data API cancels a statement
-- after seconds), and each read repeats that stretch. Repeated rows are
-- harmless: devices merge by id.
--
-- `total` counts every row of the player in the same snapshot, so a device
-- that does not add up to it knows it missed something and reads it all again.
create function public.pull_progress(since bigint default null) returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'events', (
      select coalesce(jsonb_agg(e.body), '[]') from public.progress_events e
      where e.created_at >= coalesce(to_timestamp(since / 1000.0), '-infinity')
    ),
    'rounds', (
      select coalesce(jsonb_agg(jsonb_build_object('mode', r.mode, 'day', r.day, 'round', r.round)), '[]')
      from public.daily_rounds r
      where r.created_at >= coalesce(to_timestamp(since / 1000.0), '-infinity')
    ),
    'total', (select count(*) from public.progress_events) + (select count(*) from public.daily_rounds),
    'cursor', floor(extract(epoch from now() - interval '10 minutes') * 1000)::bigint
  );
$$;

revoke execute on function public.pull_progress(bigint) from public, anon;
grant execute on function public.pull_progress(bigint) to authenticated;

create index progress_events_by_time on public.progress_events (user_id, created_at);
