-- The daily climb: tables only the server reaches, and finished climbs among
-- the synced rounds. Run with `npx supabase test db`.
begin;
select plan(36);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');

-- Neither visitors nor players reach the tables.
set local role anon;
select throws_ok($$ select * from public.daily_climbs $$, '42501', null, 'visitors cannot read climbs');
select throws_ok($$ select * from public.daily_climb_days $$, '42501', null, 'nor the questions kept with the bands');
reset role;
set local role authenticated;
select throws_ok($$ select * from public.daily_climbs $$, '42501', null, 'players cannot read climbs directly');
select throws_ok(
  $$ insert into public.daily_climbs (user_id, day) values ('00000000-0000-0000-0000-00000000000a', 1) $$,
  '42501', null, 'players cannot write climbs'
);
select throws_ok($$ update public.daily_climbs set points = 1000 $$, '42501', null, 'players cannot give themselves points');
select throws_ok($$ select * from public.daily_climb_days $$, '42501', null, 'players cannot read the questions directly');
select throws_ok(
  $$ insert into public.daily_climb_days (day, questions) values (1, '[1,2,3,4,5]') $$,
  '42501', null, 'players cannot choose questions'
);
reset role;

-- The server's role (the test needs to see pgTAP's functions as that role; the service does not).
grant usage on schema extensions to daily_server;
set local role daily_server;
select throws_ok(
  $$ insert into public.daily_climbs (user_id, day) values ('00000000-0000-0000-0000-00000000000a', 1) $$,
  '23503', null, 'a climb needs the questions of its day'
);
select lives_ok($$ insert into public.daily_climb_days (day, questions) values (1, '[1,2,3,4,5]') $$, 'the server stores the questions of a day');
select throws_ok(
  $$ update public.daily_climb_days set questions = '[5,4,3,2,1]' $$,
  '42501', null, 'the questions of a day are never rewritten'
);
select throws_ok($$ delete from public.daily_climb_days $$, '42501', null, 'nor deleted');
select throws_ok($$ insert into public.daily_climb_days (day, questions) values (2, '[1,2,3,4]') $$, '23514', null, 'a day has five questions');
select throws_ok($$ insert into public.daily_climb_days (day, questions) values (2, '{"a":1}') $$, '23514', null, 'in a list');

select lives_ok(
  $$ insert into public.daily_climbs (user_id, day, answers, bands)
     values ('00000000-0000-0000-0000-00000000000a', 1, '{BRA}', '{0}') $$,
  'the server records a climb'
);
select throws_ok(
  $$ update public.daily_climbs set answers = '{BRA,ARG}' $$, '23514', null, 'an answer has a band'
);
select throws_ok(
  $$ update public.daily_climbs set answers = '{BRA,ARG}', bands = '{0,6}' $$, '23514', null, 'one of the five, or none'
);
select throws_ok(
  $$ update public.daily_climbs set answers = '{BRA,ARG}', bands = '{0,null}' $$, '23514', null, 'always known'
);
select throws_ok($$ update public.daily_climbs set points = 0 $$, '23514', null, 'a climb in play has no points');
select throws_ok(
  $$ update public.daily_climbs set answers = '{A,B,C,D,E,F}', bands = '{1,1,1,1,1,1}', finished_at = now(), points = 0 $$,
  '23514', null, 'a climb has five answers at most'
);
select throws_ok(
  $$ update public.daily_climbs set answers = '{A,B,C,D,E}', bands = '{1,1,1,1,1}' $$, '23514', null, 'the fifth one ends it'
);
select throws_ok(
  $$ update public.daily_climbs set answers = '{A,B,C,D,E}', bands = '{1,1,1,1,1}', finished_at = now(), points = 1001 $$,
  '23514', null, 'the summit is worth 1000'
);
select throws_ok(
  $$ update public.daily_climbs set answers = '{A,B,C,D,E}', bands = '{1,1,1,1,1}', finished_at = now(), points = 200, unranked = true $$,
  '23514', null, 'an unranked climb has no points'
);
select lives_ok(
  $$ update public.daily_climbs set answers = '{A,B,C,D,E}', bands = '{1,1,1,1,1}', finished_at = now(), points = 200 $$,
  'a finished climb has points'
);
select throws_ok(
  $$ update public.daily_climbs set user_id = '00000000-0000-0000-0000-00000000000b' $$,
  '42501', null, 'a climb never moves to another player'
);
select throws_ok($$ update public.daily_climbs set day = 2 $$, '42501', null, 'nor to another day');
select throws_ok($$ delete from public.daily_climbs $$, '42501', null, 'the server cannot delete climbs');

-- Finished climbs among the synced rounds.
select lives_ok(
  $$ insert into public.daily_rounds (user_id, mode, day, round) values
     ('00000000-0000-0000-0000-00000000000a', 'path', 1, '{"prompts":[1,2,3,4,5],"answers":[1,2,3,4,5],"bands":[1,1,1,1,1]}') $$,
  'the server hands the finished climb to the sync'
);
reset role;
select set_config('role', 'authenticated', true),
       set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select lives_ok(
  $$ select public.push_progress('[]', '[
       {"mode":"path","day":1,"round":{"prompts":[5,4,3,2,1],"answers":[1,2,3,4,5],"bands":[1,1,1,1,1]}},
       {"mode":"path","day":2,"round":{"prompts":[1,2,3,4,5],"answers":[1,2,3,4,5],"bands":[5,null,1,1,1]}}
     ]') $$,
  'a device pushes the climbs played on it'
);
select is(
  (select round -> 'prompts' from public.daily_rounds where mode = 'path' and day = 1), '[1,2,3,4,5]',
  'the copy the account already had stays'
);
select throws_ok(
  $$ select public.push_progress('[]', '[{"mode":"path","day":3,"round":{"status":"won"}}]') $$,
  '23514', null, 'a climb is five questions'
);
select throws_ok(
  $$ select public.push_progress('[]', '[{"mode":"path","day":3,"round":{"prompts":[1,2,3,4,5],"answers":[1,2,3,4],"bands":[1,1,1,1]}}]') $$,
  '23514', null, 'with five answers'
);
select throws_ok(
  $$ select public.push_progress('[]', '[{"mode":"flag","day":3,"round":{"prompts":[1,2,3,4,5],"status":"playing"}}]') $$,
  '23514', null, 'the other modes are still won or lost'
);
select is(public.pull_progress() -> 'climbs' -> 'total', '2', 'a read counts the climbs of the account');
reset role;

-- Everything of a player goes with the account; the questions, which are everyone's, stay.
delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';
select is((select count(*) from public.daily_climbs where day = 1), 0::bigint, 'deleting the account deletes its climbs');
select is((select count(*) from public.daily_rounds where mode = 'path' and day in (1, 2)), 0::bigint, 'the synced ones too');
select is((select count(*) from public.daily_climb_days where day = 1), 1::bigint, 'but not the questions of the day');

select * from finish();
rollback;
