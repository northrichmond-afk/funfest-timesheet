-- Fun Fest Hub — migration 050: staff roles (Staff, Manager, Deputy Manager, Admin, Tester) and permissions
-- Run once in Supabase (after 049): SQL Editor → New query → paste → Run. Safe to run again.
--  • staff.job_role: the person's role. Admin and Tester get full access (staff.role is kept in step: 'admin' for
--    them, 'staff' for the others), so every existing admin check keeps working.
--  • Setup › Permissions saves which staff app tabs each other role can use in orgs.details.permissions
--    ({ "staff": ["today", ...], "manager": [...], "deputy": [...] }); no ticks saved yet = everything.
--  • has_staff_permission(area) checks it; the Children tab's functions (QR check-in) now require 'children'.

alter table staff add column if not exists job_role text not null default 'staff';
alter table staff drop constraint if exists staff_job_role_check;
alter table staff add constraint staff_job_role_check check (job_role in ('staff', 'manager', 'deputy', 'admin', 'tester'));
update staff set job_role = 'admin' where role = 'admin' and job_role not in ('admin', 'tester');

-- keep role (admin pages and database access) in step with job_role
create or replace function staff_job_role_sync() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.job_role = 'staff' and new.role = 'admin' then new.job_role := 'admin'; end if;   -- added the old way
  elsif new.job_role is not distinct from old.job_role and new.role is distinct from old.role then
    new.job_role := case when new.role = 'admin' then 'admin' when old.job_role in ('admin', 'tester') then 'staff' else old.job_role end;
  end if;
  new.role := case when new.job_role in ('admin', 'tester') then 'admin' else 'staff' end;
  return new;
end $$;
drop trigger if exists staff_job_role_sync on staff;
create trigger staff_job_role_sync before insert or update on staff for each row execute function staff_job_role_sync();

create or replace function has_staff_permission(p_area text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff s join orgs o on o.id = s.org_id
    where s.id = current_staff_id()
      and (s.job_role in ('admin', 'tester') or s.role = 'admin'
           or jsonb_typeof(o.details->'permissions'->s.job_role) is distinct from 'array'
           or (o.details->'permissions'->s.job_role) ? p_area))
$$;
revoke execute on function has_staff_permission(text) from public, anon;
grant execute on function has_staff_permission(text) to authenticated;

-- Children tab (QR check-in): also needs the 'children' permission
create or replace function staff_scan_club_ok(p_club text) returns boolean
language sql stable security definer set search_path = public as $$
  select has_staff_permission('children') and exists (select 1 from staff s where s.id = current_staff_id() and s.status in ('invited', 'active')
    and (s.role = 'admin' or exists (select 1 from sites v where v.org_id = s.org_id and v.club_slug = p_club
      and (v.id = s.default_site_id or v.id = any(s.site_ids)))))
$$;
revoke execute on function staff_scan_club_ok(text) from public, anon;
