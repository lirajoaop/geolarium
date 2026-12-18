-- Progress sync: each player's event log and finished daily rounds.
-- Rows are only ever inserted. A sync sends what the server lacks and reads
-- everything back, so sending the same rows twice changes nothing.

create schema if not exists private;

create table public.progress_events (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 80),
  body jsonb not null check (
    jsonb_typeof(body) = 'object'
    and pg_column_size(body) <= 1024
    and body ->> 'id' = id
    and body ->> 'kind' in ('answer', 'legacy')
  ),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.daily_rounds (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mode text not null check (mode in ('hotcold', 'flag')),
  day integer not null check (day >= 0),
  round jsonb not null check (
    jsonb_typeof(round) = 'object'
    and pg_column_size(round) <= 4096
    and round ->> 'status' in ('won', 'lost')
  ),
  created_at timestamptz not null default now(),
  primary key (user_id, mode, day)
);

alter table public.progress_events enable row level security;
alter table public.daily_rounds enable row level security;

-- A player reads and adds only their own rows. There is no update or delete
-- policy: a leaked session can add rows but never rewrite or erase history.
create policy "players read their events" on public.progress_events
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "players add their events" on public.progress_events
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "players read their rounds" on public.daily_rounds
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "players add their rounds" on public.daily_rounds
  for insert to authenticated with check ((select auth.uid()) = user_id);

revoke all on public.progress_events, public.daily_rounds from anon, authenticated;
grant select, insert on public.progress_events, public.daily_rounds to authenticated;

-- Caps rows per player, so one account cannot fill the database.
create function private.enforce_progress_quota() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cap integer := tg_argv[0]::integer;
begin
  if exists (
    select 1
    from (select distinct user_id from added) as a
    where (
      select count(*) from public.progress_events e where e.user_id = a.user_id
    ) + (
      select count(*) from public.daily_rounds r where r.user_id = a.user_id
    ) > cap
  ) then
    raise exception 'progress quota exceeded' using errcode = '54000';
  end if;
  return null;
end;
$$;

create trigger progress_events_quota
  after insert on public.progress_events
  referencing new table as added
  for each statement execute function private.enforce_progress_quota('20000');

create trigger daily_rounds_quota
  after insert on public.daily_rounds
  referencing new table as added
  for each statement execute function private.enforce_progress_quota('20000');

-- Adds a batch of events and rounds in one transaction, skipping the ones the
-- server already has. A daily event and its round always arrive together, so
-- when two devices finished the same daily, the server keeps one device's pair.
create function public.push_progress(events jsonb, rounds jsonb) returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if jsonb_typeof(events) <> 'array' or jsonb_typeof(rounds) <> 'array'
    or jsonb_array_length(events) > 500 or jsonb_array_length(rounds) > 100 then
    raise exception 'invalid batch' using errcode = '22023';
  end if;

  insert into public.progress_events (id, body)
  select e ->> 'id', e from jsonb_array_elements(events) as e
  on conflict do nothing;

  insert into public.daily_rounds (mode, day, round)
  select r ->> 'mode', (r ->> 'day')::integer, r -> 'round' from jsonb_array_elements(rounds) as r
  on conflict do nothing;
end;
$$;

revoke execute on function public.push_progress(jsonb, jsonb) from public, anon;
grant execute on function public.push_progress(jsonb, jsonb) to authenticated;
