-- Fun Fest Hub — migration 094: hourly rates with start dates
-- Run once in Supabase (after 093): SQL Editor → New query → paste → Run. Safe to run again.
-- staff.hourly_rate stays a person's first rate; staff.rate_changes holds the later ones, [{ "from": "2027-01-01", "rate": 12.71,
-- "by": …, "at": … }]. The app pays each shift at the rate for its own day (shared/payrate.js), so a rise never changes
-- earlier months. Nobody has a later rate to start with, so no figures change.
--  • What's saved is checked: real-looking dates, each once, and rates from £0 to £1,000. No first rate = no rates at all.
--  • Only an Admin can change it (the 079 guard now covers it too).
--  • A change that would alter someone's pay for a shift in a locked pay period is refused (filling in a missing rate isn't).

alter table staff add column if not exists rate_changes jsonb not null default '[]'::jsonb;

create or replace function rate_changes_ok(p_first numeric, p_changes jsonb) returns boolean
language sql immutable set search_path = public as $$
  select case
    when jsonb_typeof(p_changes) is distinct from 'array' then false
    when jsonb_array_length(p_changes) = 0 then true
    when p_first is null then false
    else (select bool_and(coalesce(x ->> 'from', '') ~ '^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$'
                          and case when jsonb_typeof(x -> 'rate') = 'number' then (x ->> 'rate')::numeric between 0 and 1000 else false end)
                 and count(distinct x ->> 'from') = count(*)
          from jsonb_array_elements(p_changes) x) end
$$;
alter table staff drop constraint if exists staff_rate_changes_ok;
alter table staff add constraint staff_rate_changes_ok check (rate_changes_ok(hourly_rate, rate_changes));

-- The rate on a day (as rateOn in shared/payrate.js)
create or replace function rate_on(p_first numeric, p_changes jsonb, p_day date) returns numeric
language sql stable set search_path = public as $$
  select coalesce((select (x ->> 'rate')::numeric from jsonb_array_elements(p_changes) x
                    where (x ->> 'from') collate "C" <= to_char(p_day, 'YYYY-MM-DD') order by (x ->> 'from') collate "C" desc limit 1), p_first)
$$;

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
    or new.holiday_pay is distinct from old.holiday_pay or new.rate_changes is distinct from old.rate_changes) then
    raise exception 'Only an Admin can change a person''s Admin settings (name, login email, role, rate, venues, payroll, holiday pay, lunch break)';
  end if;
  return new;
end $$;

create or replace function staff_rate_lock_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare a date; b date;
begin
  if new.hourly_rate is not distinct from old.hourly_rate and new.rate_changes is not distinct from old.rate_changes then return new; end if;
  select l.period_start, l.period_end into a, b
    from time_entries e
    cross join lateral (select (e.actual_start at time zone 'Europe/London')::date as day) d
    join locked_periods l on l.org_id = new.org_id and d.day between l.period_start and l.period_end
   where e.staff_id = new.id
     and rate_on(old.hourly_rate, old.rate_changes, d.day) is not null        -- filling in a missing rate is fine
     and rate_on(old.hourly_rate, old.rate_changes, d.day) is distinct from rate_on(new.hourly_rate, new.rate_changes, d.day)
   order by l.period_start limit 1;
  if a is not null then
    raise exception 'Not saved: this would change their pay from % to %, which is locked. Start the new rate after that, or unlock it on Setup › Locked pay periods',
      to_char(a, 'FMDD Mon YYYY'), to_char(b, 'FMDD Mon YYYY');
  end if;
  return new;
end $$;
drop trigger if exists staff_rate_lock_guard on staff;
create trigger staff_rate_lock_guard before update of hourly_rate, rate_changes on staff for each row execute function staff_rate_lock_guard();

-- The Payroll pages get the later rates too (otherwise as in 092)
create or replace function payroll_home() returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := payroll_org_gate();
begin
  perform payroll_note('opened payroll');
  return jsonb_build_object(
    'settings', coalesce((select details from payroll_settings where org_id = o), '{}'),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'status', s.status, 'job_role', s.job_role, 'on_payroll', s.on_payroll, 'holiday_pay', s.holiday_pay, 'hourly_rate', s.hourly_rate, 'rate_changes', s.rate_changes,
                 'payroll', (select to_jsonb(p) - 'org_id' from payroll_people p where p.staff_id = s.id),
                 'ni_number', pr.ni_number, 'date_of_birth', pr.date_of_birth, 'start_date', pr.start_date) order by s.name), '[]')
               from staff s left join staff_profiles pr on pr.staff_id = s.id where s.org_id = o and not s.is_super and s.status <> 'pending'),
    'opening', (select coalesce(jsonb_agg(jsonb_build_object('staff_id', staff_id, 'tax_year', tax_year, 'figures', figures)), '[]') from payroll_opening where org_id = o),
    'runs', (select coalesce(jsonb_agg(to_jsonb(r) - 'org_id' order by pay_date desc, created_at desc), '[]') from pay_runs r where org_id = o),
    'payments', (select coalesce(jsonb_agg(to_jsonb(h) - 'org_id'), '[]') from payroll_payments h where org_id = o));
end $$;
