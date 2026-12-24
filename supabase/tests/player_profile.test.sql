-- The player's profile: who reads and writes it, what it accepts, and the read that brings it.
-- Run with `npx supabase test db`.
begin;
select plan(31);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');

create function pg_temp.act_as(uid text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- Pushes a profile of the caller with one field changed.
create function pg_temp.push_with(change jsonb) returns jsonb language sql as $$
  select public.push_profile(auth.uid(), '{"nickname":"Ana","gender":"f","title":null}'::jsonb || change, false);
$$;

set local role anon;
select throws_ok(
  $$ select public.push_profile('00000000-0000-0000-0000-00000000000a', '{"nickname":"Ana","gender":"f","title":null}', false) $$,
  '42501', null, 'signed-out visitors cannot push a profile'
);
select throws_ok($$ select * from public.player_profiles $$, '42501', null, 'nor read any');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');

select is(public.pull_progress() -> 'profile', 'null', 'an account with no profile reads null');

select is(
  public.push_profile(auth.uid(), '{"nickname":"Ana","gender":"f","title":"traveller:Europe"}', true),
  '{"nickname":"Ana","gender":"f","title":"traveller:Europe"}',
  'an account with no profile takes the one offered'
);
select is(
  public.push_profile(auth.uid(), '{"nickname":"Lia","gender":"m","title":null}', true),
  '{"nickname":"Ana","gender":"f","title":"traveller:Europe"}',
  'one that has a profile keeps it, and says which'
);
select is(
  public.push_profile(auth.uid(), '{"nickname":null,"gender":"neutral","title":null}', false),
  '{"nickname":null,"gender":"neutral","title":null}',
  'a change replaces the whole profile'
);
select is(public.pull_progress() -> 'profile', '{"nickname":null,"gender":"neutral","title":null}', 'and is read back');
select is(
  public.pull_progress((extract(epoch from now() + interval '1 hour') * 1000)::bigint) -> 'profile',
  '{"nickname":null,"gender":"neutral","title":null}',
  'whatever the cursor of the read'
);

select lives_ok(
  $$ select pg_temp.push_with(jsonb_build_object('nickname', repeat('🦊', 20))) $$, 'a nickname has up to 20 characters'
);
select throws_ok(
  $$ select pg_temp.push_with(jsonb_build_object('nickname', repeat('x', 21))) $$, '23514', null, 'not 21'
);
select throws_ok($$ select pg_temp.push_with('{"nickname":"x"}') $$, '23514', null, 'nor only one');
select throws_ok($$ select pg_temp.push_with('{"nickname":""}') $$, '23514', null, 'nor none at all');
select throws_ok($$ select pg_temp.push_with('{"nickname":" Ana"}') $$, '23514', null, 'nor a space at the ends');
select throws_ok(
  $$ select pg_temp.push_with('{"nickname":"an\u202ea"}') $$, '23514', null, 'nor a character that turns the text around'
);
select throws_ok($$ select pg_temp.push_with('{"nickname":"an\u200ba"}') $$, '23514', null, 'nor an invisible one');
select throws_ok($$ select pg_temp.push_with('{"nickname":"an\na"}') $$, '23514', null, 'nor a line break');
select lives_ok($$ select pg_temp.push_with('{"nickname":"João d''Ávila 2"}') $$, 'accents, spaces and signs are fine');

select throws_ok($$ select pg_temp.push_with('{"gender":"x"}') $$, '23514', null, 'an unknown gender is refused');
select throws_ok($$ select pg_temp.push_with('{"gender":null}') $$, '23502', null, 'and so is a missing one');

select lives_ok(
  $$ select pg_temp.push_with('{"title":"newer:title-2030"}') $$, 'a title only a newer game knows is accepted'
);
select throws_ok(
  $$ select pg_temp.push_with(jsonb_build_object('title', repeat('x', 41))) $$, '23514', null, 'a title is short'
);
select throws_ok($$ select pg_temp.push_with('{"title":"<b>king</b>"}') $$, '23514', null, 'and an id, not a text');

select throws_ok($$ delete from public.player_profiles $$, '42501', null, 'a profile goes only with the account');

select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');

select is((select count(*) from public.player_profiles), 0::bigint, 'another player does not see it');
select is(public.pull_progress() -> 'profile', 'null', 'nor reads it for their own');
select throws_ok(
  $$ select public.push_profile('00000000-0000-0000-0000-00000000000a', '{"nickname":"Bia","gender":"f","title":null}', false) $$,
  '42501', null, 'nobody replaces another player''s profile'
);
select throws_ok(
  $$ select public.push_profile('00000000-0000-0000-0000-00000000000a', '{"nickname":"Bia","gender":"f","title":null}', true) $$,
  '42501', null, 'nor offers one in their name'
);
update public.player_profiles set nickname = 'Bia';
select lives_ok($$ select pg_temp.push_with('{"nickname":"Bia"}') $$, 'each has their own');
select throws_ok(
  $$ update public.player_profiles set user_id = '00000000-0000-0000-0000-00000000000a' $$,
  '42501', null, 'and cannot give it to another'
);

reset role;
select is(
  (select nickname from public.player_profiles where user_id = '00000000-0000-0000-0000-00000000000a'), 'Ana',
  'the first player''s profile was not touched'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.player_profiles'::regclass), 'row-level security is on'
);

select * from finish();
rollback;
