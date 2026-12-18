-- Fun Fest Hub — migration 062: the Staff role becomes two roles, Play Leader and Play Worker
-- Run once in Supabase (after 061): SQL Editor → New query → paste → Run. Safe to run again.
--  • staff.job_role: 'play_leader' / 'play_worker' / 'manager' / 'deputy' / 'admin' / 'tester'. Everyone who was
--    'staff' becomes a Play Worker (change any Play Leaders on Employees › Admin).
--  • Setup › Roles and permissions: both new roles start with the ticks the Staff role had.
--  • New people default to Play Worker; staff.role stays in step as before ('admin' for Admin / Tester, 'staff' else).

alter table staff drop constraint if exists staff_job_role_check;
update staff set job_role = 'play_worker' where job_role = 'staff';
alter table staff alter column job_role set default 'play_worker';
alter table staff add constraint staff_job_role_check check (job_role in ('play_leader', 'play_worker', 'manager', 'deputy', 'admin', 'tester'));

create or replace function staff_job_role_sync() returns trigger language plpgsql as $$
begin
  if new.job_role = 'staff' then new.job_role := 'play_worker'; end if;   -- an older page still sending 'staff'
  if tg_op = 'INSERT' then
    if new.job_role = 'play_worker' and new.role = 'admin' then new.job_role := 'admin'; end if;   -- added the old way
  elsif new.job_role is not distinct from old.job_role and new.role is distinct from old.role then
    new.job_role := case when new.role = 'admin' then 'admin' when old.job_role in ('admin', 'tester') then 'play_worker' else old.job_role end;
  end if;
  new.role := case when new.job_role in ('admin', 'tester') then 'admin' else 'staff' end;
  return new;
end $$;

-- the Staff role's ticks go to both new roles
update orgs set details = jsonb_set(details, '{permissions}',
    ((details->'permissions') - 'staff')
    || jsonb_build_object('play_leader', coalesce(details->'permissions'->'play_leader', details->'permissions'->'staff'),
                          'play_worker', coalesce(details->'permissions'->'play_worker', details->'permissions'->'staff')))
  where jsonb_typeof(details->'permissions'->'staff') = 'array';
