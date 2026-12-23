-- Asking whether an account still exists. Run with `npx supabase test db`.
begin;
select plan(4);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');

set local role anon;
select throws_ok(
  $$ select public.account_exists('00000000-0000-0000-0000-00000000000b') $$,
  '42501', null, 'signed-out visitors cannot ask'
);
reset role;

select set_config('role', 'authenticated', true),
       set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select is(public.account_exists('00000000-0000-0000-0000-00000000000b'), true, 'an account in use exists');

reset role;
delete from auth.users where id = '00000000-0000-0000-0000-00000000000b';
set local role authenticated;
select is(public.account_exists('00000000-0000-0000-0000-00000000000b'), false, 'an erased account does not');

select throws_ok($$ select email from auth.users $$, '42501', null, 'players still cannot read the accounts');

select * from finish();
rollback;
