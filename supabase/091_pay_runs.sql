-- 091: practice pay runs (menu Payroll; admin/payroll.js, sums in shared/payroll/).
--  • payroll_settings: PAYE references, pay day, Employment Allowance, pension rates (one row per franchisee).
--  • payroll_opening: each person's figures so far this tax year from the software used before.
--  • pay_runs: a draft, then approved: the lines are kept exactly as worked out and can't be edited. Every run is a
--    practice run for now: nothing here files anything with HMRC.
--  • payroll_payments: what was paid to HMRC for a tax month.
--  • No direct table access; every function goes through payroll_org_gate (090): Admins of that franchisee only.

create table if not exists payroll_settings (
  org_id uuid primary key references orgs(id),
  details jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(), updated_by text
);
create table if not exists payroll_opening (
  org_id uuid not null references orgs(id),
  staff_id uuid not null references staff(id) on delete cascade,
  tax_year int not null check (tax_year between 2020 and 2100),
  figures jsonb not null,                    -- pence: pay, tax, niPay, ee, er, student, postgrad, penEe, penEr
  primary key (staff_id, tax_year)
);
create table if not exists pay_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  tax_year int not null, tax_month int not null check (tax_month between 1 and 12),
  pay_date date not null, hours_from date not null, hours_to date not null check (hours_to >= hours_from),
  status text not null default 'draft' check (status in ('draft', 'approved')),
  practice boolean not null default true,
  changes jsonb not null default '{}'::jsonb,   -- per person: extra lines, left out, the old software's net pay to compare
  lines jsonb, totals jsonb, version text,      -- filled in when approved
  created_at timestamptz not null default now(), created_by text,
  updated_at timestamptz not null default now(),
  approved_at timestamptz, approved_by text
);
create index if not exists pay_runs_org on pay_runs (org_id, pay_date);
create unique index if not exists pay_runs_one_draft on pay_runs (org_id) where status = 'draft';
create table if not exists payroll_payments (
  org_id uuid not null references orgs(id),
  tax_year int not null, tax_month int not null check (tax_month between 1 and 12),
  amount numeric(12,2) not null, paid_on date not null, ref text,
  updated_at timestamptz not null default now(), updated_by text,
  primary key (org_id, tax_year, tax_month)
);
do $$ declare t text; begin
  foreach t in array array['payroll_settings', 'payroll_opening', 'pay_runs', 'payroll_payments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

-- the log also keeps what happens to pay runs and settings (no person)
alter table payroll_log alter column staff_id drop not null;
alter table payroll_log drop constraint if exists payroll_log_action_check;
create or replace function payroll_note(p_action text, p_fields text[] default null) returns void
language plpgsql security definer set search_path = public as $$
declare me staff;
begin
  select * into me from staff where id = current_staff_id();
  if p_action = 'opened payroll' and exists (select 1 from payroll_log where action = p_action and by_email = me.email and at > now() - interval '30 minutes') then return; end if;
  insert into payroll_log (org_id, by_name, by_email, action, fields) values (me.org_id, me.name, me.email, p_action, p_fields);
end $$;
revoke all on function payroll_note(text, text[]) from public, anon, authenticated;

-- Everything the Payroll pages need.
create or replace function payroll_home() returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := payroll_org_gate();
begin
  perform payroll_note('opened payroll');
  return jsonb_build_object(
    'settings', coalesce((select details from payroll_settings where org_id = o), '{}'),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'status', s.status, 'job_role', s.job_role, 'on_payroll', s.on_payroll, 'hourly_rate', s.hourly_rate,
                 'payroll', (select to_jsonb(p) - 'org_id' from payroll_people p where p.staff_id = s.id),
                 'ni_number', pr.ni_number, 'date_of_birth', pr.date_of_birth, 'start_date', pr.start_date) order by s.name), '[]')
               from staff s left join staff_profiles pr on pr.staff_id = s.id where s.org_id = o and not s.is_super and s.status <> 'pending'),
    'opening', (select coalesce(jsonb_agg(jsonb_build_object('staff_id', staff_id, 'tax_year', tax_year, 'figures', figures)), '[]') from payroll_opening where org_id = o),
    'runs', (select coalesce(jsonb_agg(to_jsonb(r) - 'org_id' order by pay_date desc, created_at desc), '[]') from pay_runs r where org_id = o),
    'payments', (select coalesce(jsonb_agg(to_jsonb(h) - 'org_id'), '[]') from payroll_payments h where org_id = o));
end $$;

create or replace function payroll_settings_save(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := payroll_org_gate(); me text := (select name from staff where id = current_staff_id());
begin
  if jsonb_typeof(p) <> 'object' then raise exception 'Nothing to save'; end if;
  insert into payroll_settings (org_id, details, updated_by) values (o, p, me)
    on conflict (org_id) do update set details = excluded.details, updated_at = now(), updated_by = excluded.updated_by;
  perform payroll_note('changed payroll settings');
end $$;

-- p: { "<staff id>": { pence figures } }; null figures take the person's row out
create or replace function payroll_opening_save(p_year int, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := payroll_org_gate(); k text; v jsonb;
begin
  if exists (select 1 from pay_runs where org_id = o and tax_year = p_year and status = 'approved') then
    raise exception 'Reopen this year''s approved pay runs first: they were worked out from these figures'; end if;
  for k, v in select * from jsonb_each(p) loop
    if not exists (select 1 from staff where id = k::uuid and org_id = o and not is_super) then raise exception 'Person not found'; end if;
    if v is null or v = 'null'::jsonb then delete from payroll_opening where staff_id = k::uuid and tax_year = p_year;
    else insert into payroll_opening (org_id, staff_id, tax_year, figures) values (o, k::uuid, p_year, v)
           on conflict (staff_id, tax_year) do update set figures = excluded.figures; end if;
  end loop;
  perform payroll_note('changed figures so far this year', array[p_year::text]);
end $$;

-- Make or change the draft (one at a time). Dates' tax year and month are worked out here.
create or replace function pay_run_save(p_id uuid, p_pay_date date, p_from date, p_to date, p_changes jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare o uuid := payroll_org_gate(); me text := (select name from staff where id = current_staff_id()); r uuid; y int; m int;
begin
  if p_pay_date is null or p_from is null or p_to is null then raise exception 'Fill in the dates'; end if;
  if p_to - p_from > 62 then raise exception 'The hours can''t cover more than two months'; end if;
  y := extract(year from p_pay_date - interval '3 months 5 days')::int;
  m := extract(month from p_pay_date - interval '3 months 5 days')::int;
  if exists (select 1 from pay_runs where org_id = o and status = 'approved' and pay_date > p_pay_date) then
    raise exception 'There''s already an approved pay run with a later pay date'; end if;
  if p_id is null then
    if exists (select 1 from pay_runs where org_id = o and status = 'draft') then raise exception 'Finish or delete the draft pay run first'; end if;
    insert into pay_runs (org_id, tax_year, tax_month, pay_date, hours_from, hours_to, changes, created_by) values (o, y, m, p_pay_date, p_from, p_to, coalesce(p_changes, '{}'), me) returning id into r;
    perform payroll_note('started a pay run', array[p_pay_date::text]);
  else
    update pay_runs set tax_year = y, tax_month = m, pay_date = p_pay_date, hours_from = p_from, hours_to = p_to, changes = coalesce(p_changes, '{}'), updated_at = now()
      where id = p_id and org_id = o and status = 'draft' returning id into r;
    if r is null then raise exception 'That pay run isn''t a draft any more: refresh the page'; end if;
  end if;
  return r;
end $$;

-- Keep the figures. p_after: the last approved run the sums were based on, so two people can't approve on old figures.
create or replace function pay_run_approve(p_id uuid, p_after uuid, p_lines jsonb, p_totals jsonb, p_version text) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := payroll_org_gate(); me text := (select name from staff where id = current_staff_id()); r pay_runs; last_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('pay_run' || o::text));
  select * into r from pay_runs where id = p_id and org_id = o;
  if r.id is null or r.status <> 'draft' then raise exception 'That pay run isn''t a draft any more: refresh the page'; end if;
  select id into last_id from pay_runs where org_id = o and status = 'approved' order by pay_date desc, approved_at desc limit 1;
  if last_id is distinct from p_after then raise exception 'Another pay run changed since these figures were worked out: refresh the page'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'There''s nobody in this pay run'; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l where not exists (select 1 from staff where id = (l ->> 'staff_id')::uuid and org_id = o and not is_super)) then
    raise exception 'Person not found'; end if;
  update pay_runs set status = 'approved', practice = true, lines = p_lines, totals = p_totals, version = p_version, approved_at = now(), approved_by = me, updated_at = now() where id = p_id;
  perform payroll_note('approved a practice pay run', array[r.pay_date::text]);
end $$;

-- Only the newest approved run can be opened again (later ones are worked out from it), and only while there's no draft.
create or replace function pay_run_reopen(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := payroll_org_gate(); r pay_runs;
begin
  perform pg_advisory_xact_lock(hashtext('pay_run' || o::text));
  select * into r from pay_runs where org_id = o and status = 'approved' order by pay_date desc, approved_at desc limit 1;
  if r.id is distinct from p_id then raise exception 'Only the newest approved pay run can be reopened'; end if;
  if not r.practice then raise exception 'That pay run isn''t a practice run'; end if;
  if exists (select 1 from pay_runs where org_id = o and status = 'draft') then raise exception 'Finish or delete the draft pay run first'; end if;
  update pay_runs set status = 'draft', lines = null, totals = null, approved_at = null, approved_by = null, updated_at = now() where id = p_id;
  perform payroll_note('reopened a practice pay run', array[r.pay_date::text]);
end $$;

create or replace function pay_run_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := payroll_org_gate(); d date;
begin
  delete from pay_runs where id = p_id and org_id = o and status = 'draft' returning pay_date into d;
  if d is null then raise exception 'Only a draft can be deleted'; end if;
  perform payroll_note('deleted a draft pay run', array[d::text]);
end $$;

create or replace function payroll_payment_save(p_year int, p_month int, p_amount numeric, p_paid_on date, p_ref text) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := payroll_org_gate(); me text := (select name from staff where id = current_staff_id());
begin
  if p_amount is null then delete from payroll_payments where org_id = o and tax_year = p_year and tax_month = p_month;
  else insert into payroll_payments (org_id, tax_year, tax_month, amount, paid_on, ref, updated_by) values (o, p_year, p_month, p_amount, p_paid_on, nullif(btrim(p_ref), ''), me)
         on conflict (org_id, tax_year, tax_month) do update set amount = excluded.amount, paid_on = excluded.paid_on, ref = excluded.ref, updated_at = now(), updated_by = excluded.updated_by; end if;
  perform payroll_note('recorded an HMRC payment', array[p_year || ' month ' || p_month]);
end $$;

do $$ declare f text; begin
  foreach f in array array['payroll_home()', 'payroll_settings_save(jsonb)', 'payroll_opening_save(int, jsonb)', 'pay_run_save(uuid, date, date, date, jsonb)',
      'pay_run_approve(uuid, uuid, jsonb, jsonb, text)', 'pay_run_reopen(uuid)', 'pay_run_delete(uuid)', 'payroll_payment_save(int, int, numeric, date, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
