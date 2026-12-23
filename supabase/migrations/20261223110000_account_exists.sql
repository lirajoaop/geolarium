-- Tells a signed-in player whether an account still exists. A device asks it
-- about the account it last synced with, before dropping the progress that
-- account's server copy holds: if the account was erased, there is no copy.
--
-- Players cannot read auth.users, so the function runs with its owner's rights
-- (`security definer`). It gives away one bit about an id nobody can guess.
create function public.account_exists(account uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from auth.users where id = account);
$$;

revoke execute on function public.account_exists(uuid) from public, anon;
grant execute on function public.account_exists(uuid) to authenticated;
