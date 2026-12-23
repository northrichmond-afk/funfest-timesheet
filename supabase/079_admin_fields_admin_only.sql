-- 079: the Admin settings of a person (name, login email, role, hourly rate, default venue, venues they work at) can be
-- changed only by someone whose role is Admin. Testers (full access otherwise) see them read-only in the app
-- (Employees › 👤 Open › Admin), and this trigger refuses the change in the database too.
-- Status (Complete / Invite / Archive buttons) is not included. Applicants and the app's own functions run without a
-- Tester signed in, so they are not affected.

create or replace function staff_admin_fields_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare my_role text;
begin
  select coalesce(job_role, case when role = 'admin' then 'admin' else 'play_worker' end) into my_role
    from staff where id = current_staff_id();
  if my_role = 'tester' and (
       new.name is distinct from old.name or lower(new.email) is distinct from lower(old.email)
    or new.job_role is distinct from old.job_role or new.hourly_rate is distinct from old.hourly_rate
    or new.default_site_id is distinct from old.default_site_id or new.site_ids is distinct from old.site_ids) then
    raise exception 'Only an Admin can change a person''s Admin settings (name, login email, role, rate, venues)';
  end if;
  return new;
end $$;

drop trigger if exists staff_admin_fields_guard on staff;
create trigger staff_admin_fields_guard before update on staff for each row execute function staff_admin_fields_guard();
