-- 090: payroll details per person, as HMRC needs them on an FPS (Employees › double-click › Payroll).
--  • payroll_people: legal name, gender, address, payroll ID, starter declaration / P45, tax code, NI letter, student loans,
--    director, hours band, leaving date. NI number, date of birth and start date stay in staff_profiles (one copy).
--  • No direct access to the tables: only payroll_person_get / payroll_person_save, which check who is asking and write
--    payroll_log (who opened or changed whose details, and which fields; never the values). The log can't be changed.
--  • Who: job role Admin of that franchisee (not Testers, Managers or Deputies). The super user is refused at every
--    franchisee but their own business: we supply the software, each franchisee runs its own payroll.
--  • Only where the franchisee has the Payroll feature (Features per club; business-wide).

create table if not exists payroll_people (
  staff_id uuid primary key references staff(id) on delete cascade,
  org_id uuid not null references orgs(id),
  forename text, surname text,
  gender text check (gender in ('M', 'F')),
  address1 text, address2 text, town text, county text, postcode text, country text,
  no_ni boolean not null default false,             -- has no NI number yet
  payroll_id text check (length(payroll_id) <= 35),
  already_reported boolean not null default false,  -- already on this employer's payroll with HMRC (not a new starter)
  starter_declaration text check (starter_declaration in ('A', 'B', 'C')),
  p45_leaving_date date, p45_tax_code text, p45_month1 boolean not null default false,
  p45_pay numeric(12,2) check (p45_pay >= 0), p45_tax numeric(12,2),
  tax_code text, tax_month1 boolean not null default false,
  ni_letter text check (ni_letter ~ '^[A-Z]$'),
  student_loan text check (student_loan in ('1', '2', '4', '5')),
  postgrad_loan boolean not null default false,
  is_director boolean not null default false, director_since date,
  director_ni text check (director_ni in ('AN', 'AL')),
  hours_band text check (hours_band in ('A', 'B', 'C', 'D', 'E')),
  irregular boolean not null default false,
  leaving_date date,
  pay_type text not null default 'hourly' check (pay_type in ('hourly', 'salary')), monthly_salary numeric(10,2) check (monthly_salary >= 0),
  in_pension boolean not null default false,
  updated_at timestamptz not null default now(), updated_by text
);
create unique index if not exists payroll_people_payroll_id on payroll_people (org_id, lower(payroll_id)) where payroll_id is not null;
alter table payroll_people enable row level security;     -- no policies: nobody reads or writes it directly
revoke all on payroll_people from anon, authenticated;

create table if not exists payroll_log (
  id bigserial primary key,
  org_id uuid not null references orgs(id),
  staff_id uuid not null, staff_name text,                -- kept after the person is deleted, so no foreign key
  by_name text, by_email text,
  action text not null check (action in ('opened', 'changed')),
  fields text[],
  at timestamptz not null default now()
);
create index if not exists payroll_log_person on payroll_log (staff_id, at desc);
alter table payroll_log enable row level security;
revoke all on payroll_log from anon, authenticated;
create or replace function payroll_log_guard() returns trigger language plpgsql as $$
begin raise exception 'The payroll log can''t be changed or deleted'; end $$;
drop trigger if exists payroll_log_guard on payroll_log;
create trigger payroll_log_guard before update or delete on payroll_log for each row execute function payroll_log_guard();

-- Who may use payroll at all: returns their franchisee, or refuses. Not callable from the app.
create or replace function payroll_org_gate() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare me staff;
begin
  select * into me from staff where id = current_staff_id();
  if me.id is null or me.role <> 'admin' or coalesce(me.job_role, 'admin') <> 'admin' then
    raise exception 'Only an Admin can open payroll details'; end if;
  if is_super_user() and me.org_id <> '00000000-0000-0000-0000-00000000f001' then
    raise exception 'Payroll is private to each franchisee: the super user can''t open it'; end if;
  if exists (select 1 from clubs where org_id = me.org_id)
     and not exists (select 1 from clubs where org_id = me.org_id and (features is null or 'payroll' = any(features))) then
    raise exception 'Payroll isn''t switched on for this business'; end if;
  return me.org_id;
end $$;
revoke all on function payroll_org_gate() from public, anon, authenticated;
-- The same for one person's details: returns the person.
create or replace function payroll_gate(p_staff uuid) returns staff
language plpgsql stable security definer set search_path = public as $$
declare o uuid := payroll_org_gate(); s staff;
begin
  select * into s from staff where id = p_staff and org_id = o and not is_super;
  if not found then raise exception 'Person not found'; end if;
  return s;
end $$;
revoke all on function payroll_gate(uuid) from public, anon, authenticated;

create or replace function payroll_person_get(p_staff uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s staff := payroll_gate(p_staff); me staff;
begin
  select * into me from staff where id = current_staff_id();
  if not exists (select 1 from payroll_log where staff_id = s.id and by_email = me.email and at > now() - interval '10 minutes') then
    insert into payroll_log (org_id, staff_id, staff_name, by_name, by_email, action) values (s.org_id, s.id, s.name, me.name, me.email, 'opened');
  end if;
  return jsonb_build_object(
    'payroll', (select to_jsonb(p) - 'org_id' from payroll_people p where p.staff_id = s.id),
    'profile', (select jsonb_build_object('full_name', full_name, 'address', address, 'ni_number', ni_number, 'date_of_birth', date_of_birth, 'start_date', start_date)
                from staff_profiles where staff_id = s.id),
    'log', (select coalesce(jsonb_agg(x), '[]') from (select by_name, action, fields, at from payroll_log where staff_id = s.id order by id desc limit 10) x));
end $$;

-- Saves the whole form. p: payroll_people's fields, plus ni_number, date_of_birth and start_date (kept in staff_profiles).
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
      pay_type = excluded.pay_type, monthly_salary = excluded.monthly_salary, in_pension = excluded.in_pension,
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
revoke all on function payroll_person_get(uuid) from public, anon;
revoke all on function payroll_person_save(uuid, jsonb) from public, anon;
grant execute on function payroll_person_get(uuid) to authenticated;
grant execute on function payroll_person_save(uuid, jsonb) to authenticated;

-- Switch the feature on for our own business (its clubs have a feature list); every other franchisee stays off.
select set_config('ff.club_features', 'on', true);
update clubs set features = array_append(features, 'payroll')
 where org_id = '00000000-0000-0000-0000-00000000f001' and features is not null and not 'payroll' = any(features);
-- A club elsewhere with no list has every feature: give it the list of everything there was before payroll, so nothing
-- it sees changes and payroll stays off until the super user ticks it.
update clubs set features = array['timesheets','rota','children','accidents','activities','parent_emails','onboarding','payments','invoices','pnl']
 where org_id <> '00000000-0000-0000-0000-00000000f001' and features is null;
select set_config('ff.club_features', 'off', true);
