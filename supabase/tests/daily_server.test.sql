-- The daily server's tables: answers nobody but the server may read, and the
-- server's own role, which can do the diário's work and nothing more.
-- Run with `npx supabase test db`.
begin;
select plan(30);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com');

-- A play begun on the server is ranked until the server learns it began elsewhere.
select col_default_is('public', 'daily_plays', 'unranked', 'false', 'a new play is ranked');

-- The answers are the secret: no player and no visitor reads or writes them.
set local role anon;
select throws_ok($$ select * from public.daily_answers $$, '42501', null, 'visitors cannot read answers');
reset role;
set local role authenticated;
select throws_ok($$ select * from public.daily_answers $$, '42501', null, 'players cannot read answers');
select throws_ok(
  $$ insert into public.daily_answers (mode, day, country_id) values ('flag', 1, 'BRA') $$,
  '42501', null, 'players cannot choose answers'
);
select throws_ok($$ select * from public.daily_plays $$, '42501', null, 'players cannot read plays directly');
select throws_ok(
  $$ insert into public.daily_plays (user_id, mode, day) values ('00000000-0000-0000-0000-00000000000a', 'flag', 1) $$,
  '42501', null, 'players cannot write plays'
);
reset role;

-- The server's role (the test needs to see pgTAP's functions as that role; the service does not).
grant usage on schema extensions to daily_server;
set local role daily_server;
select lives_ok(
  $$ insert into public.daily_answers (mode, day, country_id) values ('flag', 1, 'BRA') $$,
  'the server stores an answer'
);
select lives_ok(
  $$ insert into public.daily_answers (mode, day, country_id) values ('flag', 1, 'ARG') on conflict do nothing $$,
  'asking again changes nothing'
);
select is(
  (select country_id from public.daily_answers where mode = 'flag' and day = 1), 'BRA',
  'the first answer stays'
);
select throws_ok(
  $$ update public.daily_answers set country_id = 'ARG' where mode = 'flag' and day = 1 $$,
  '42501', null, 'an answer, once stored, is never rewritten'
);
select throws_ok(
  $$ insert into public.daily_answers (mode, day, country_id) values ('flag', 2, 'brazil') $$,
  '23514', null, 'an answer is a country id'
);

select lives_ok(
  $$ insert into public.daily_plays (user_id, mode, day, guesses, hints, status)
     values ('00000000-0000-0000-0000-00000000000a', 'flag', 1, array['ARG'], 0, 'playing') $$,
  'the server records a play'
);
select lives_ok(
  $$ update public.daily_plays set guesses = array['ARG', 'BRA'], status = 'won', finished_at = now()
     where user_id = '00000000-0000-0000-0000-00000000000a' and mode = 'flag' and day = 1 $$,
  'and updates it'
);
select lives_ok(
  $$ update public.daily_plays set points = 870
     where user_id = '00000000-0000-0000-0000-00000000000a' and mode = 'flag' and day = 1 $$,
  'a finished round has points'
);
select throws_ok(
  $$ update public.daily_plays set points = 1001
     where user_id = '00000000-0000-0000-0000-00000000000a' $$,
  '23514', null, 'never more than a first guess is worth'
);
select throws_ok(
  $$ update public.daily_plays set unranked = true
     where user_id = '00000000-0000-0000-0000-00000000000a' $$,
  '23514', null, 'an unranked round has no points'
);
select throws_ok(
  $$ insert into public.daily_plays (user_id, mode, day, points)
     values ('00000000-0000-0000-0000-00000000000a', 'flag', 2, 0) $$,
  '23514', null, 'nor has one in play'
);
select throws_ok(
  $$ update public.daily_plays set status = 'cheated'
     where user_id = '00000000-0000-0000-0000-00000000000a' $$,
  '23514', null, 'a play has a known status'
);
select lives_ok(
  $$ insert into public.daily_rounds (user_id, mode, day, round)
     values ('00000000-0000-0000-0000-00000000000a', 'flag', 1, '{"status":"won"}') $$,
  'the server hands the finished round to the sync'
);
select throws_ok($$ select * from auth.users $$, '42501', null, 'the server role cannot read accounts');

-- And nothing beyond the diário: no one's progress, no reading or rewriting the
-- synced rounds, no deleting, no account functions.
select throws_ok($$ select * from public.progress_events $$, '42501', null, 'the server cannot read progress');
select throws_ok(
  $$ insert into public.progress_events (user_id, id, body)
     values ('00000000-0000-0000-0000-00000000000a', 'e1', '{"id":"e1","kind":"legacy"}') $$,
  '42501', null, 'the server cannot write progress'
);
select throws_ok($$ select * from public.daily_rounds $$, '42501', null, 'the server cannot read synced rounds');
select throws_ok($$ update public.daily_rounds set round = '{}' $$, '42501', null, 'the server cannot rewrite synced rounds');
select throws_ok($$ delete from public.daily_rounds $$, '42501', null, 'the server cannot delete synced rounds');
select throws_ok($$ delete from public.daily_plays $$, '42501', null, 'the server cannot delete plays');
select throws_ok($$ delete from public.daily_answers $$, '42501', null, 'the server cannot delete answers');
select throws_ok($$ select public.delete_account() $$, '42501', null, 'the server cannot delete accounts');
select throws_ok(
  $$ select public.push_progress('[]'::jsonb, '[]'::jsonb) $$,
  '42501', null, 'the server cannot push progress'
);
reset role;

-- A play belongs to its player: it goes when they delete their account.
delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';
select is(
  (select count(*) from public.daily_plays where user_id = '00000000-0000-0000-0000-00000000000a'), 0::bigint,
  'deleting the account deletes its plays'
);

select * from finish();
rollback;
