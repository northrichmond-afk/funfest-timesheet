-- Fun Fest Timesheet — migration 027: tighten who can call the database functions (security advisor)
-- Run once in Supabase (after 026): SQL Editor → New query → paste → Run. Safe to run again.
--
-- 1. Signed-out visitors (anon) can call only the two referee-page functions. Every other
--    SECURITY DEFINER function needs a signed-in user (and still checks who that is inside).
--    Signed-out requests to tables now get "permission denied" instead of an empty list.
-- 2. Trigger functions and the sign-up hook can't be called through the API at all.
-- 3. distance_m gets a fixed search_path.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname, p.prorettype = 'trigger'::regtype as is_trigger
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
  loop
    if f.proname in ('reference_get', 'reference_submit') then
      continue;                                             -- the referee page has no login
    end if;
    execute format('revoke execute on function %s from public, anon', f.sig);
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f.sig);       -- server-side (Edge Function)
    end if;
    if f.is_trigger or f.proname = 'hook_before_user_created' then
      execute format('revoke execute on function %s from authenticated', f.sig);   -- run by the database only
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

-- The sign-up hook is run by Supabase Auth only
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
  end if;
end $$;

alter function public.distance_m(double precision, double precision, double precision, double precision) set search_path = public;

-- What signed-out visitors can still run (should be only reference_get and reference_submit)
select p.proname as anon_can_run
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')
order by 1;
