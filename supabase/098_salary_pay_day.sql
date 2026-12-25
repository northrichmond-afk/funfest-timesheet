-- 098: Timesheets counts a salary when the dates include the day it's paid (it was whole months only), so payroll_salaries also gives
--  each person's pay day: their own (097), else Payroll › Setup's, else the last day of the month. Otherwise as in 095.

create or replace function payroll_salaries() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o uuid := payroll_org_gate();
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('staff_id', s.id, 'monthly_salary', p.monthly_salary, 'start_date', pr.start_date, 'leaving_date', p.leaving_date,
            'pay_day', coalesce(p.pay_day::text, (select details ->> 'payDay' from payroll_settings where org_id = o), 'last'))), '[]')
          from payroll_people p join staff s on s.id = p.staff_id left join staff_profiles pr on pr.staff_id = s.id
          where s.org_id = o and not s.is_super and s.on_payroll and p.pay_type = 'salary' and p.monthly_salary > 0
            and (s.status in ('active', 'invited') or p.leaving_date is not null));
end $$;
revoke all on function payroll_salaries() from public, anon;
grant execute on function payroll_salaries() to authenticated;
