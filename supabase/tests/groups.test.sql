-- Groups: no player reaches them but through the daily server, whose role can
-- do that work and nothing more, and a group outlives its owner but not its last member.
-- Run with `npx supabase test db`.
begin;
select plan(27);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');
insert into public.player_profiles (user_id, nickname, gender) values
  ('00000000-0000-0000-0000-00000000000a', 'Ana', 'f');

-- The server's role (the test needs to see pgTAP's functions as that role; the service does not).
grant usage on schema extensions to daily_server;
set local role daily_server;
select lives_ok(
  $$ insert into public.groups (id, name, code) values ('10000000-0000-0000-0000-000000000000', 'Família', 'ABCD2345') $$,
  'the server makes a group'
);
select lives_ok(
  $$ insert into public.group_members (group_id, user_id) values
       ('10000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000a'),
       ('10000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000b') $$,
  'and adds members'
);
select throws_ok(
  $$ insert into public.group_members (group_id, user_id)
     values ('10000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000a') $$,
  '23505', null, 'a player is in a group once'
);
select lives_ok(
  $$ select 1 from public.groups where code = 'ABCD2345' for update $$, 'the server locks a group'
);
select lives_ok($$ update public.groups set code = 'WXYZ6789' $$, 'the server changes a code');
select is((select code from public.groups), 'WXYZ6789', 'and the new code stays');
select is((select nickname from public.player_profiles), 'Ana', 'the server reads profiles');

select throws_ok(
  $$ insert into public.groups (name, code) values ('Amigos', 'WXYZ6789') $$,
  '23505', null, 'no two groups share a code'
);
select throws_ok(
  $$ insert into public.groups (name, code) values ('Amigos', 'ABCD0000') $$,
  '23514', null, 'a code has no look-alikes'
);
select throws_ok(
  $$ insert into public.groups (name, code) values ('A', 'ABCD2345') $$,
  '23514', null, 'a name is not too short'
);
select throws_ok(
  $$ insert into public.groups (name, code) values (' Amigos', 'ABCD2345') $$,
  '23514', null, 'nor has spaces at the ends'
);
select throws_ok(
  $$ insert into public.groups (name, code) values (U&'Ami\200bgos', 'ABCD2345') $$,
  '23514', null, 'nor invisible characters'
);

select throws_ok($$ update public.groups set name = 'Outro' $$, '42501', null, 'the server cannot rename a group');
select throws_ok($$ delete from public.groups $$, '42501', null, 'the server cannot delete a group');
select throws_ok($$ update public.group_members set joined_at = now() $$, '42501', null, 'the server cannot rewrite a membership');
select throws_ok($$ update public.player_profiles set nickname = 'Bia' $$, '42501', null, 'the server cannot change a profile');
reset role;

-- Players and visitors have no way in.
set local role anon;
select throws_ok($$ select * from public.groups $$, '42501', null, 'visitors cannot read groups');
select throws_ok($$ select * from public.group_members $$, '42501', null, 'visitors cannot read members');
reset role;
select set_config('role', 'authenticated', true),
  set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select throws_ok($$ select * from public.groups $$, '42501', null, 'players cannot read groups, not even theirs');
select throws_ok($$ select * from public.group_members $$, '42501', null, 'players cannot read members');
select throws_ok(
  $$ insert into public.group_members (group_id, user_id)
     values ('10000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000a') $$,
  '42501', null, 'players cannot add themselves'
);
select throws_ok($$ delete from public.group_members $$, '42501', null, 'players cannot remove members');
select throws_ok($$ select private.drop_empty_groups() $$, '42501', null, 'nor call the clean-up');

-- Ana made the group, and erases her account.
select lives_ok($$ select public.delete_account() $$, 'a member erases their account');
reset role;
select is(
  (select user_id from public.group_members order by position limit 1), '00000000-0000-0000-0000-00000000000b',
  'the group passes to the oldest member left'
);
select set_config('role', 'authenticated', true),
  set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
select lives_ok($$ select public.delete_account() $$, 'the last member erases theirs');
reset role;
select is((select count(*) from public.groups), 0::bigint, 'and the group goes with them');

select * from finish();
rollback;
