-- Fun Fest Hub — migration 103: security advisor tidy-up (1 January 2027)
-- Run once in Supabase (after 102): SQL Editor → New query → paste → Run. Safe to run again.
-- Changes no data and nothing anyone sees.
--
-- 1. Functions made since 027 without a fixed search_path get one.
-- 2. Trigger functions are run by the database only, so nobody can call them through the API
--    (triggers still fire: that doesn't need the permission).
-- 3. Signed-out visitors can't call is_super_user() (it only ever told them "no").
-- Left alone on purpose: the view staff_names (limits its own rows), and the functions signed-out
-- visitors need, each of which checks a private link or key (referee page, parent's accident
-- link, the clubs' Google scripts).
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('data_deletions_keep', 'staff_job_role_sync', 'woo_fetch_due', 'send_child_names', 'accident_name_key',
        'accident_name_match', 'super_access_log_guard', 'staff_super_guard', 'clubs_features_guard', 'child_name_norm', 'payroll_log_guard')
  loop
    execute format('alter function %s set search_path = public', f.sig);
  end loop;

  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')   -- not an extension's
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;

revoke execute on function is_super_user() from public, anon;
grant execute on function is_super_user() to authenticated;
