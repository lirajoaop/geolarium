-- Incremental reads of the progress sync. Run with `npx supabase test db`.
-- Rows committed out of order need two connections: see server/internal/store/sync_test.go.
begin;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');

insert into public.progress_events (user_id, id, body, created_at) values
  ('00000000-0000-0000-0000-00000000000a', 'old', '{"id":"old","kind":"answer"}', now() - interval '1 day'),
  ('00000000-0000-0000-0000-00000000000a', 'new', '{"id":"new","kind":"answer"}', now()),
  ('00000000-0000-0000-0000-00000000000b', 'b1', '{"id":"b1","kind":"answer"}', now());
insert into public.daily_rounds (user_id, mode, day, round, created_at) values
  ('00000000-0000-0000-0000-00000000000a', 'flag', 8, '{"status":"won"}', now() - interval '1 day'),
  ('00000000-0000-0000-0000-00000000000a', 'flag', 9, '{"status":"lost"}', now()),
  ('00000000-0000-0000-0000-00000000000a', 'path', 8, '{"prompts":[1,2,3,4,5],"answers":[1,2,3,4,5],"bands":[1,2,3,4,5]}', now() - interval '1 day'),
  ('00000000-0000-0000-0000-00000000000a', 'path', 9, '{"prompts":[1,2,3,4,5],"answers":[1,2,3,4,5],"bands":[5,4,3,2,1]}', now()),
  ('00000000-0000-0000-0000-00000000000b', 'path', 9, '{"prompts":[1,2,3,4,5],"answers":[5,4,3,2,1],"bands":[5,4,3,2,1]}', now());

set local role anon;
select throws_ok($$ select public.pull_progress() $$, '42501', null, 'signed-out visitors cannot pull');
reset role;

select set_config('role', 'authenticated', true),
       set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select is(jsonb_array_length(public.pull_progress() -> 'events'), 2, 'a first read brings every event of the player');
select is(jsonb_array_length(public.pull_progress() -> 'rounds'), 2, 'and every round');
select is(public.pull_progress() -> 'total', '4', 'the total counts the player''s rows only, and no climb');
select is(jsonb_array_length(public.pull_progress() -> 'climbs' -> 'rounds'), 2, 'the climbs come apart, where an older version of the game does not look');

create temp table second_read as
  select public.pull_progress((public.pull_progress() ->> 'cursor')::bigint) as page;
select is(page -> 'events', '[{"id":"new","kind":"answer"}]', 'the next read brings only recent events') from second_read;
select is(page -> 'rounds', '[{"mode":"flag","day":9,"round":{"status":"lost"}}]', 'and recent rounds') from second_read;
select is(page -> 'total', '4', 'but still counts them all') from second_read;
select is(
  page -> 'climbs' -> 'rounds', '[{"day":9,"round":{"prompts":[1,2,3,4,5],"answers":[1,2,3,4,5],"bands":[5,4,3,2,1]}}]',
  'the next read brings only recent climbs too'
) from second_read;
select is(page -> 'climbs' -> 'total', '2', 'and counts all the player''s') from second_read;

select is(
  public.pull_progress((extract(epoch from now() + interval '1 hour') * 1000)::bigint) -> 'events', '[]',
  'nothing new is an empty list, not null'
);
select is(
  public.pull_progress((extract(epoch from now() + interval '1 hour') * 1000)::bigint) -> 'climbs', '{"rounds":[],"total":2}',
  'for climbs as well'
);
select ok(
  to_timestamp((public.pull_progress() ->> 'cursor')::bigint / 1000.0) <= now() - interval '10 minutes',
  'the cursor stays behind the read'
);

select * from finish();
rollback;
