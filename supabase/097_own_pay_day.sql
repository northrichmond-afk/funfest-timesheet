-- 097: a pay day of someone's own (Employees › double-click › Payroll › Pay), e.g. a salary paid on the 25th while everyone else is paid
--  on the pay run's date. Empty = the run's date. From the 6th only: tax months start on the 6th, so an earlier day would be in another
--  tax month from the rest of the run. 31 = the last day of the month. payroll_person_save as in 090, plus this field.
alter table payroll_people add column if not exists pay_day smallint check (pay_day between 6 and 31);

create or replace function payroll_person_save(p_staff uuid, p jsonb) returns text[]
language plpgsql security definer set search_path = public as $$
declare s staff := payroll_gate(p_staff); me staff; old_row jsonb; old_prof jsonb; new_row payroll_people; prof jsonb; changed text[];
begin
  select * into me from staff where id = current_staff_id();
  -- empty text is "not filled in"
  select coalesce(jsonb_object_agg(key, case when jsonb_typeof(value) = 'string' and btrim(value #>> '{}') = '' then 'null'::jsonb else value end), '{}') into p from jsonb_each(p);
  select to_jsonb(x) into old_row from payroll_people x where staff_id = s.id;
  select jsonb_build_object('ni_number', ni_number, 'date_of_birth', date_of_birth, 'start_date', start_date) into old_prof from staff_profiles where staff_id = s.id;
  prof := jsonb_build_object('ni_number', p -> 'ni_number', 'date_of_birth', p -> 'date_of_birth', 'start_date', p -> 'start_date');
  if (prof ->> 'ni_number') is not null and replace(prof ->> 'ni_number', ' ', '') !~ '^[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z][0-9]{6}[A-D]$' then
    raise exception 'That NI number isn''t in the right format'; end if;

  new_row := jsonb_populate_record(null::payroll_people,
    '{"no_ni":false,"already_reported":false,"p45_month1":false,"tax_month1":false,"postgrad_loan":false,"is_director":false,"irregular":false,"in_pension":false,"pay_type":"hourly"}'::jsonb
    || jsonb_strip_nulls(p) || jsonb_build_object('staff_id', s.id, 'org_id', s.org_id, 'updated_at', now(), 'updated_by', me.name));

  select array_agg(k order by k) into changed from (
    select key k from jsonb_each(to_jsonb(new_row)) where key not in ('staff_id', 'org_id', 'updated_at', 'updated_by')
       and value is distinct from coalesce(old_row -> key, case when jsonb_typeof(value) = 'boolean' then 'false'::jsonb when key = 'pay_type' then '"hourly"'::jsonb else 'null'::jsonb end)
    union all
    select key from jsonb_each(prof) where value #>> '{}' is distinct from coalesce(old_prof, '{}') ->> key) c;
  if changed is null then return '{}'; end if;

  begin
    insert into payroll_people select (new_row).*
    on conflict (staff_id) do update set
      forename = excluded.forename, surname = excluded.surname, gender = excluded.gender, address1 = excluded.address1, address2 = excluded.address2,
      town = excluded.town, county = excluded.county, postcode = excluded.postcode, country = excluded.country, no_ni = excluded.no_ni,
      payroll_id = excluded.payroll_id, already_reported = excluded.already_reported, starter_declaration = excluded.starter_declaration,
      p45_leaving_date = excluded.p45_leaving_date, p45_tax_code = excluded.p45_tax_code, p45_month1 = excluded.p45_month1,
      p45_pay = excluded.p45_pay, p45_tax = excluded.p45_tax, tax_code = excluded.tax_code, tax_month1 = excluded.tax_month1,
      ni_letter = excluded.ni_letter, student_loan = excluded.student_loan, postgrad_loan = excluded.postgrad_loan,
      is_director = excluded.is_director, director_since = excluded.director_since, director_ni = excluded.director_ni,
      hours_band = excluded.hours_band, irregular = excluded.irregular, leaving_date = excluded.leaving_date,
      pay_type = excluded.pay_type, monthly_salary = excluded.monthly_salary, in_pension = excluded.in_pension, pay_day = excluded.pay_day,
      updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  exception when unique_violation then raise exception 'Someone else already has that payroll ID';
  end;
  if changed && array['ni_number', 'date_of_birth', 'start_date'] then
    insert into staff_profiles (staff_id, full_name, ni_number, date_of_birth, start_date)
    values (s.id, s.name, prof ->> 'ni_number', (prof ->> 'date_of_birth')::date, (prof ->> 'start_date')::date)
    on conflict (staff_id) do update set ni_number = excluded.ni_number, date_of_birth = excluded.date_of_birth, start_date = excluded.start_date;
  end if;
  insert into payroll_log (org_id, staff_id, staff_name, by_name, by_email, action, fields) values (s.org_id, s.id, s.name, me.name, me.email, 'changed', changed);
  return changed;
end $$;
