-- Deleting an account: a player erases only themselves, and everything they own goes with them.
-- Run with `npx supabase test db`.
begin;
select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');

insert into public.progress_events (user_id, id, body) values
  ('00000000-0000-0000-0000-00000000000a', 'a1', '{"id":"a1","kind":"answer"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b1', '{"id":"b1","kind":"answer"}');
insert into public.daily_rounds (user_id, mode, day, round) values
  ('00000000-0000-0000-0000-00000000000a', 'flag', 9, '{"status":"won"}'),
  ('00000000-0000-0000-0000-00000000000b', 'flag', 9, '{"status":"lost"}');
insert into public.player_profiles (user_id, nickname, gender) values
  ('00000000-0000-0000-0000-00000000000a', 'Ana', 'f'),
  ('00000000-0000-0000-0000-00000000000b', 'Bia', 'f');

create function pg_temp.act_as(uid text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- Signed-out visitors have no account to delete.
set local role anon;
select throws_ok($$ select public.delete_account() $$, '42501', null, 'signed-out visitors cannot delete accounts');
reset role;

-- A session whose user is not known (no `sub`) deletes nothing either.
select set_config('role', 'authenticated', true), set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.delete_account() $$, '28000', null, 'a token without a user deletes nothing');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ select public.delete_account() $$, 'a player deletes their own account');

reset role;
select is(
  (select count(*) from auth.users where id = '00000000-0000-0000-0000-00000000000a'), 0::bigint,
  'the account is gone'
);
select is(
  (select count(*) from public.progress_events where user_id = '00000000-0000-0000-0000-00000000000a'), 0::bigint,
  'their events went with it'
);
select is(
  (select count(*) from public.daily_rounds where user_id = '00000000-0000-0000-0000-00000000000a'), 0::bigint,
  'their daily rounds went with it'
);
select is(
  (select count(*) from public.player_profiles where user_id = '00000000-0000-0000-0000-00000000000a'), 0::bigint,
  'their profile went with it'
);
select is(
  (select count(*) from auth.users where id = '00000000-0000-0000-0000-00000000000b'), 1::bigint,
  'another player''s account is untouched'
);
select is(
  (select count(*) from public.progress_events where user_id = '00000000-0000-0000-0000-00000000000b')
    + (select count(*) from public.daily_rounds where user_id = '00000000-0000-0000-0000-00000000000b'),
  2::bigint,
  'another player''s progress is untouched'
);
select is(
  (select nickname from public.player_profiles where user_id = '00000000-0000-0000-0000-00000000000b'), 'Bia',
  'and so is their profile'
);

-- The function takes no argument, so there is no way to name someone else.
select is(
  (select pronargs from pg_proc where oid = 'public.delete_account'::regproc), 0::smallint,
  'delete_account takes no user id'
);

select * from finish();
rollback;
