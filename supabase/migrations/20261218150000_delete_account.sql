-- Lets a signed-in player erase their own account (LGPD). Everything they own
-- (progress_events, daily_rounds) goes with them through `on delete cascade`.
--
-- Players have no grant on auth.users, so the function runs with its owner's
-- rights (`security definer`). That is safe only because it takes no argument
-- and deletes exactly the caller's own id, read from the verified token.
create function public.delete_account() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  delete from auth.users where id = uid;
end;
$$;

revoke execute on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
