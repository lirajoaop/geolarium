-- The daily challenge, validated on the server. The answer of each day lives
-- only here, chosen by the Go service from its secret and frozen on first use.
-- Players never touch these tables: the service does, under its own role.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'daily_server') then
    -- No login and no password: whoever deploys the service gives it one.
    create role daily_server nologin;
  end if;
end
$$;
-- So the migration role (and the tests) can act as it.
grant daily_server to postgres;

create table public.daily_answers (
  mode text not null check (mode in ('hotcold', 'flag')),
  day integer not null check (day >= 0),
  country_id text not null check (country_id ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now(),
  primary key (mode, day)
);

-- One player's round of one mode on one day, as the server saw it.
create table public.daily_plays (
  user_id uuid not null references auth.users (id) on delete cascade,
  mode text not null check (mode in ('hotcold', 'flag')),
  day integer not null check (day >= 0),
  guesses text[] not null default '{}' check (cardinality(guesses) <= 250),
  hints integer not null default 0 check (hints between 0 and 4),
  status text not null default 'playing' check (status in ('playing', 'won', 'lost')),
  -- Begun on the device before the server saw it: the server holds only part of it.
  unranked boolean not null default false,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (user_id, mode, day)
);

alter table public.daily_answers enable row level security;
alter table public.daily_plays enable row level security;

-- No policy for players, and no grant: the Data API cannot reach either table.
revoke all on public.daily_answers, public.daily_plays from anon, authenticated;

-- The service reads and stores answers (never rewrites them), and records plays.
grant usage on schema public to daily_server;
grant select, insert on public.daily_answers to daily_server;
grant select, insert, update on public.daily_plays to daily_server;
create policy "the daily server reads answers" on public.daily_answers
  for select to daily_server using (true);
create policy "the daily server stores answers" on public.daily_answers
  for insert to daily_server with check (true);
create policy "the daily server reads plays" on public.daily_plays
  for select to daily_server using (true);
create policy "the daily server records plays" on public.daily_plays
  for insert to daily_server with check (true);
create policy "the daily server updates plays" on public.daily_plays
  for update to daily_server using (true) with check (true);

-- A finished round also goes to the player's synced rounds, for their other devices.
grant insert on public.daily_rounds to daily_server;
create policy "the daily server adds finished rounds" on public.daily_rounds
  for insert to daily_server with check (true);

-- The row quota counts a player's rows whoever inserts them, so it runs with
-- its owner's rights: the service has no grant on progress_events.
alter function private.enforce_progress_quota() security definer;
