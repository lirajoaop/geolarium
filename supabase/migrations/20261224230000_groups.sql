-- Groups of friends that compare their daily challenges. Only the Go service
-- reads and writes them, under its own role: players have no grant here, so the
-- rules of who sees what live in one place.

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  -- Cleaned by the service as a nickname is: no spaces at the ends, no invisible characters.
  name text not null check (
    char_length(name) between 2 and 40
    and name = btrim(name)
    and name !~ '[\u0001-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]'
  ),
  -- What an invite link carries. No letters or digits that look alike.
  code text not null unique check (code ~ '^[2-9A-HJKMNP-Z]{8}$'),
  created_at timestamptz not null default now()
);

create table public.group_members (
  -- How the group refers to a member, so that no player learns another's account id.
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Order of arrival. The first one still here owns the group, so a group
  -- whose owner leaves, or erases the account, passes to the next.
  position bigint generated always as identity,
  joined_at timestamptz not null default now(),
  unique (group_id, user_id)
);
create index group_members_by_user on public.group_members (user_id);

-- A group goes with its last member, however that member left. The lock makes
-- it wait for someone joining at the same moment, and the delete then sees them.
create function private.drop_empty_groups() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.groups g
    where g.id in (select group_id from gone)
    order by g.id
    for update;
  delete from public.groups g
    where g.id in (select group_id from gone)
      and not exists (select 1 from public.group_members m where m.group_id = g.id);
  return null;
end;
$$;
revoke execute on function private.drop_empty_groups() from public;

create trigger drop_empty_groups
  after delete on public.group_members
  referencing old table as gone
  for each statement execute function private.drop_empty_groups();

alter table public.groups enable row level security;
alter table public.group_members enable row level security;

-- No policy for players, and no grant: the Data API cannot reach either table.
revoke all on public.groups, public.group_members from anon, authenticated;

-- The service makes groups, changes their code, and adds and removes members.
grant select, insert, update (code) on public.groups to daily_server;
grant select, insert, delete on public.group_members to daily_server;
create policy "the daily server reads groups" on public.groups
  for select to daily_server using (true);
create policy "the daily server adds groups" on public.groups
  for insert to daily_server with check (true);
create policy "the daily server changes codes" on public.groups
  for update to daily_server using (true) with check (true);
create policy "the daily server reads members" on public.group_members
  for select to daily_server using (true);
create policy "the daily server adds members" on public.group_members
  for insert to daily_server with check (true);
create policy "the daily server removes members" on public.group_members
  for delete to daily_server using (true);

-- What a group shows of each member.
grant select on public.player_profiles to daily_server;
create policy "the daily server reads profiles" on public.player_profiles
  for select to daily_server using (true);
