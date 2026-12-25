-- Fun Fest Hub — migration 092: holiday pay, per person
-- Run once in Supabase (after 091): SQL Editor → New query → paste → Run. Safe to run again.
-- staff.holiday_pay: ticked for everyone to start with. Unticked: no holiday pay (Setup › Staff rules › holiday pay rate) is
-- worked out for them, on the Timesheets summary or a practice pay run. It only counts for people on payroll, as before.
-- Only an Admin can change it (the 079 guard now covers it too).

alter table staff add column if not exists holiday_pay boolean not null default true;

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
    or new.on_payroll is distinct from old.on_payroll or new.deduct_break is distinct from old.deduct_break
    or new.holiday_pay is distinct from old.holiday_pay) then
    raise exception 'Only an Admin can change a person''s Admin settings (name, login email, role, rate, venues, payroll, holiday pay, lunch break)';
  end if;
  return new;
end $$;

-- The Payroll pages get the tick too (otherwise as in 091)
create or replace function payroll_home() returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := payroll_org_gate();
begin
  perform payroll_note('opened payroll');
  return jsonb_build_object(
    'settings', coalesce((select details from payroll_settings where org_id = o), '{}'),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'status', s.status, 'job_role', s.job_role, 'on_payroll', s.on_payroll, 'holiday_pay', s.holiday_pay, 'hourly_rate', s.hourly_rate,
                 'payroll', (select to_jsonb(p) - 'org_id' from payroll_people p where p.staff_id = s.id),
                 'ni_number', pr.ni_number, 'date_of_birth', pr.date_of_birth, 'start_date', pr.start_date) order by s.name), '[]')
               from staff s left join staff_profiles pr on pr.staff_id = s.id where s.org_id = o and not s.is_super and s.status <> 'pending'),
    'opening', (select coalesce(jsonb_agg(jsonb_build_object('staff_id', staff_id, 'tax_year', tax_year, 'figures', figures)), '[]') from payroll_opening where org_id = o),
    'runs', (select coalesce(jsonb_agg(to_jsonb(r) - 'org_id' order by pay_date desc, created_at desc), '[]') from pay_runs r where org_id = o),
    'payments', (select coalesce(jsonb_agg(to_jsonb(h) - 'org_id'), '[]') from payroll_payments h where org_id = o));
end $$;
