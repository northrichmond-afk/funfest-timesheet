-- Fun Fest Hub — migration 088: deduct the lunch break, per person
-- Run once in Supabase (after 087): SQL Editor → New query → paste → Run. Safe to run again.
-- staff.deduct_break: ticked for everyone to start with. Unticked: the unpaid lunch break (Setup › Staff rules, or the
-- rota's) is never taken off their hours. Only an Admin can change it (the 079 guard now covers it too), and Managers /
-- Deputies' reports see it through staff_names, so their hours match.

alter table staff add column if not exists deduct_break boolean not null default true;

create or replace function staff_admin_fields_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare my_role text;
begin
  select coalesce(job_role, case when role = 'admin' then 'admin' else 'play_worker' end) into my_role
    from staff where id = current_staff_id();
  if my_role = 'tester' and (
       new.name is distinct from old.name or lower(new.email) is distinct from lower(old.email)
    or new.job_role is distinct from old.job_role or new.hourly_rate is distinct from old.hourly_rate
    or new.default_site_id is distinct from old.default_site_id or new.site_ids is distinct from old.site_ids
    or new.on_payroll is distinct from old.on_payroll or new.deduct_break is distinct from old.deduct_break) then
    raise exception 'Only an Admin can change a person''s Admin settings (name, login email, role, rate, venues, payroll, lunch break)';
  end if;
  return new;
end $$;

create or replace view staff_names as
  select s.id, s.name, s.role, s.job_role, s.status, s.site_ids, s.default_site_id, s.deduct_break
  from staff s
  where s.org_id = current_org_id() and not s.is_super
    and (is_admin() or ((has_admin_area('reports') or has_admin_area('payments') or has_admin_area('invoices') or has_admin_area('info'))
         and (s.role = 'admin' or s.default_site_id = any(my_club_site_ids()) or s.site_ids && my_club_site_ids())));
revoke all on staff_names from anon;
grant select on staff_names to authenticated;
