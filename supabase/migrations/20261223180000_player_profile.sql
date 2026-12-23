-- The player's profile: nickname, gender of the titles and title in use, one
-- row per account, so it follows the player between devices. Unlike progress
-- it is replaced whole, and the last write to arrive wins.

create table public.player_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- As the game cleans it (src/engine/nickname.ts): no spaces at the ends and
  -- none of the invisible characters that let one name pass for another.
  nickname text check (
    char_length(nickname) between 2 and 20
    and nickname = btrim(nickname)
    and nickname !~ '[\u0001-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]'
  ),
  gender text not null check (gender in ('neutral', 'f', 'm')),
  -- An id of src/engine/titles.ts. The list grows with the game, so only its shape is checked.
  title text check (title ~ '^[A-Za-z0-9:_-]{1,40}$')
);

alter table public.player_profiles enable row level security;

-- A player reads and writes only their own row. It is erased only with the account.
create policy "players read their profile" on public.player_profiles
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "players add their profile" on public.player_profiles
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "players change their profile" on public.player_profiles
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.player_profiles from anon, authenticated;
grant select, insert, update on public.player_profiles to authenticated;

-- Stores a player's profile and returns the one the account has afterwards.
-- With `only_if_none`, a profile already there stays: a device that signs in
-- offers its own only to an account that has none.
--
-- The caller names the account the profile belongs to. If the session is by
-- now another account's, the insert policy refuses the row.
create function public.push_profile(owner uuid, profile jsonb, only_if_none boolean) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.player_profiles (user_id, nickname, gender, title)
  values (owner, profile ->> 'nickname', profile ->> 'gender', profile ->> 'title')
  on conflict (user_id) do update
    set nickname = excluded.nickname, gender = excluded.gender, title = excluded.title
    where not only_if_none;

  return (
    select jsonb_build_object('nickname', p.nickname, 'gender', p.gender, 'title', p.title)
    from public.player_profiles p
    where p.user_id = owner
  );
end;
$$;

revoke execute on function public.push_profile(uuid, jsonb, boolean) from public, anon;
grant execute on function public.push_profile(uuid, jsonb, boolean) to authenticated;

-- The same read as before (see the `pull_progress` migration), with the profile
-- in it, so a sync asks for both at once. `profile` is null for an account that
-- has none; a device that finds no such key knows this migration is not there.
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
      where r.created_at >= coalesce(to_timestamp(since / 1000.0), '-infinity')
    ),
    'total', (select count(*) from public.progress_events) + (select count(*) from public.daily_rounds),
    'cursor', floor(extract(epoch from now() - interval '10 minutes') * 1000)::bigint,
    'profile', (
      select jsonb_build_object('nickname', p.nickname, 'gender', p.gender, 'title', p.title)
      from public.player_profiles p
      where p.user_id = (select auth.uid())
    )
  );
$$;
