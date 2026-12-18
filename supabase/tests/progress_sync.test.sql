-- Row-level security and idempotency of the progress sync. Run with `npx supabase test db`.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');

create function pg_temp.act_as(uid text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');

select lives_ok(
  $$ select public.push_progress(
       '[{"kind":"answer","id":"e1","at":1,"day":1,"countryId":"BRA","facet":"flag","origin":"practice","correct":true},
         {"kind":"answer","id":"daily:flag:9","at":2,"day":9,"countryId":"BRA","facet":"flag","origin":"daily","correct":true}]',
       '[{"mode":"flag","day":9,"round":{"target":"BRA","guesses":["BRA"],"status":"won","hints":0}}]') $$,
  'a player pushes events and a round'
);

select lives_ok(
  $$ select public.push_progress(
       '[{"kind":"answer","id":"e1","at":1,"day":1,"countryId":"BRA","facet":"flag","origin":"practice","correct":true}]',
       '[]') $$,
  'pushing the same event again is harmless'
);

select is((select count(*) from public.progress_events), 2::bigint, 'the repeated push added nothing');

select lives_ok(
  $$ select public.push_progress(
       '[{"kind":"answer","id":"daily:flag:9","at":3,"day":9,"countryId":"BRA","facet":"flag","origin":"daily","correct":false}]',
       '[{"mode":"flag","day":9,"round":{"target":"BRA","guesses":["ARG"],"status":"lost","hints":0}}]') $$,
  'a second device sending the same daily is skipped'
);

select is(
  (select body ->> 'correct' from public.progress_events where id = 'daily:flag:9'),
  'true',
  'the first copy of a daily event stays'
);

select throws_ok(
  $$ update public.progress_events set body = body || '{"correct":false}' $$,
  '42501', null, 'players cannot rewrite their history'
);

select throws_ok($$ delete from public.progress_events $$, '42501', null, 'players cannot erase their history');

select throws_ok(
  $$ insert into public.progress_events (id, body) values ('x', '{"id":"y","kind":"answer"}') $$,
  '23514', null, 'an event whose body does not match its id is refused'
);

select throws_ok(
  $$ select public.push_progress('[{"kind":"nope","id":"y"}]', '[]') $$,
  '23514', null, 'an event of an unknown kind is refused'
);

select throws_ok(
  $$ select public.push_progress((select jsonb_agg(jsonb_build_object('id', 'b' || g, 'kind', 'answer')) from generate_series(1, 501) g), '[]') $$,
  '22023', null, 'batches over 500 events are refused'
);

select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');

select is((select count(*) from public.progress_events), 0::bigint, 'another player sees none of those rows');

select throws_ok(
  $$ insert into public.progress_events (user_id, id, body)
     values ('00000000-0000-0000-0000-00000000000a', 'forged', '{"id":"forged","kind":"answer"}') $$,
  '42501', null, 'nobody writes into another player''s log'
);

select throws_ok(
  $$ insert into public.progress_events (id, body)
     select 'q' || g, jsonb_build_object('id', 'q' || g, 'kind', 'answer') from generate_series(1, 20001) g $$,
  '54000', null, 'one player cannot go past the row quota'
);

reset role;
set local role anon;
select throws_ok($$ select public.push_progress('[]', '[]') $$, '42501', null, 'signed-out visitors cannot push');

select * from finish();
rollback;
