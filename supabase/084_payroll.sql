-- Fun Fest Hub — migration 084: staff on payroll (holiday pay)
-- Run once in Supabase (after 083): SQL Editor → New query → paste → Run. Safe to run again.
-- staff.on_payroll: everyone starts on payroll; those on payroll get holiday pay (Setup › Staff rules › holiday pay rate)
-- on the Timesheets summary. Only an Admin can change it (the 079 guard now covers it too).

alter table staff add column if not exists on_payroll boolean not null default true;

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
    or new.on_payroll is distinct from old.on_payroll) then
    raise exception 'Only an Admin can change a person''s Admin settings (name, login email, role, rate, venues, payroll)';
  end if;
  return new;
end $$;
