-- The daily climb of signed-in players, kept by the Go service so that one try
-- a day holds on every device and counts in the ranking of the groups. Its
-- questions have many right answers and none of them is a secret: what the
-- service keeps is who answered what, in which order.

-- The five questions of each day with their right answers by band, frozen the
-- first time a player asks. A change in the game's data moves the draw and the
-- bands, and everyone's climb of a day must be the same one.
create table public.daily_climb_days (
  day integer primary key check (day >= 0),
  questions jsonb not null check (
    pg_column_size(questions) <= 16384
    and coalesce(questions @@ '$.type() == "array" && $.size() == 5', false)
  ),
  created_at timestamptz not null default now()
);

-- One player's climb of one day, as the server saw it.
create table public.daily_climbs (
  user_id uuid not null references auth.users (id) on delete cascade,
  day integer not null references public.daily_climb_days (day),
  -- The countries answered, in the order of the questions.
  answers text[] not null default '{}' check (cardinality(answers) <= 5),
  -- How rare each answer was, from 1 to 5, or 0 for a wrong one.
  bands smallint[] not null default '{}' check (bands <@ '{0,1,2,3,4,5}'::smallint[]),
  -- Played in part where the server did not see it: signed out, or all at once.
  unranked boolean not null default false,
  -- What it is worth in the ranking. Null while in play, and for an unranked climb.
  points integer check (points between 0 and 1000),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (user_id, day),
  check (cardinality(bands) = cardinality(answers)),
  check ((finished_at is not null) = (cardinality(answers) = 5)),
  check ((points is not null) = (finished_at is not null and not unranked))
);

alter table public.daily_climb_days enable row level security;
alter table public.daily_climbs enable row level security;

-- No policy for players, and no grant: the Data API cannot reach either table.
revoke all on public.daily_climb_days, public.daily_climbs from anon, authenticated;

-- The service never rewrites the questions of a day, nor moves a climb to another player or day.
grant select, insert on public.daily_climb_days to daily_server;
grant select, insert, update (answers, bands, unranked, points, finished_at) on public.daily_climbs to daily_server;
create policy "the daily server reads questions" on public.daily_climb_days
  for select to daily_server using (true);
create policy "the daily server stores questions" on public.daily_climb_days
  for insert to daily_server with check (true);
create policy "the daily server reads climbs" on public.daily_climbs
  for select to daily_server using (true);
create policy "the daily server records climbs" on public.daily_climbs
  for insert to daily_server with check (true);
create policy "the daily server updates climbs" on public.daily_climbs
  for update to daily_server using (true) with check (true);

-- A finished climb travels between devices as the other rounds do. It has no
-- target and is neither won nor lost: it is its questions, answers and bands.
alter table public.daily_rounds
  drop constraint daily_rounds_mode_check,
  drop constraint daily_rounds_round_check,
  add constraint daily_rounds_mode_check check (mode in ('hotcold', 'flag', 'path')),
  add constraint daily_rounds_round_check check (
    jsonb_typeof(round) = 'object'
    and pg_column_size(round) <= 4096
    and case mode
      when 'path' then coalesce(round @@ '$.prompts.size() == 5 && $.answers.size() == 5 && $.bands.size() == 5', false)
      else round ->> 'status' in ('won', 'lost')
    end
  );

-- The same read as before (see the `player_profile` migration), with the
-- climbs apart. Out of `rounds` and `total`, they change nothing for a device
-- on a version of the game that does not know them. `climbs` has a count of
-- its own, by which a device notices it missed some; one that finds no such
-- key knows this migration is not there.
create or replace function public.pull_progress(since bigint default null) returns jsonb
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
      where r.mode <> 'path' and r.created_at >= coalesce(to_timestamp(since / 1000.0), '-infinity')
    ),
    'climbs', (
      select jsonb_build_object(
        'rounds', coalesce(
          jsonb_agg(jsonb_build_object('day', r.day, 'round', r.round))
            filter (where r.created_at >= coalesce(to_timestamp(since / 1000.0), '-infinity')),
          '[]'
        ),
        'total', count(*)
      )
      from public.daily_rounds r
      where r.mode = 'path'
    ),
    'total', (select count(*) from public.progress_events)
      + (select count(*) from public.daily_rounds r where r.mode <> 'path'),
    'cursor', floor(extract(epoch from now() - interval '10 minutes') * 1000)::bigint,
    'profile', (
      select jsonb_build_object('nickname', p.nickname, 'gender', p.gender, 'title', p.title)
      from public.player_profiles p
      where p.user_id = (select auth.uid())
    )
  );
$$;
