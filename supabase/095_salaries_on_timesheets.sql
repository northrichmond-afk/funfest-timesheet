-- Fun Fest Hub — migration 095: salaries on Timesheets
-- Run once in Supabase (after 090): SQL Editor → New query → paste → Run. Safe to run again.
-- People paid a salary (their Payroll tab), so Timesheets can list them without any shifts. Only who, how much and between
-- which dates. Same check as every payroll function: Admins of that business only.

create or replace function payroll_salaries() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o uuid := payroll_org_gate();
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('staff_id', s.id, 'monthly_salary', p.monthly_salary, 'start_date', pr.start_date, 'leaving_date', p.leaving_date)), '[]')
          from payroll_people p join staff s on s.id = p.staff_id left join staff_profiles pr on pr.staff_id = s.id
          where s.org_id = o and not s.is_super and s.on_payroll and p.pay_type = 'salary' and p.monthly_salary > 0
            and (s.status in ('active', 'invited') or p.leaving_date is not null));
end $$;
revoke all on function payroll_salaries() from public, anon;
grant execute on function payroll_salaries() to authenticated;
