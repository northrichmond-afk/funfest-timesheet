-- Fun Fest Timesheet — migration 035: AutoPay reports (e.g. Bright Horizons) for records and reconciliation
-- Run once in Supabase (after 034): SQL Editor → New query → paste → Run. Safe to run again.
--
-- A provider such as Bright Horizons pays the club in bulk and sends a report: one line per child per day of
-- care (reservation number, child, date, unit, rate, amount). Each line is kept here and linked to the website
-- order for that child and day, so the order counts as paid by the provider (Payments › AutoPay).
-- Admins only, each franchisee its own. Holds children's names: never in the code.
create table if not exists autopay_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  site text not null,                         -- club slug
  provider text not null default 'Bright Horizons',
  report text,                                -- the file it came from
  reservation text not null,
  child text not null,
  care_date date not null,
  unit text,
  rate numeric(10,2),
  amount numeric(10,2) not null,
  order_id int,                               -- the website order it pays for (null: not found)
  order_number text,
  linked_by text not null default 'auto' check (linked_by in ('auto', 'admin')),
  imported_at timestamptz not null default now(),
  unique (org_id, provider, reservation, child, care_date)
);
create index if not exists autopay_lines_order on autopay_lines (org_id, site, order_id);
alter table autopay_lines enable row level security;
drop policy if exists autopay_lines_admin on autopay_lines;
create policy autopay_lines_admin on autopay_lines for all to authenticated
  using ((select is_admin())) with check ((select is_admin()));
drop policy if exists autopay_lines_org on autopay_lines;
create policy autopay_lines_org on autopay_lines as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on autopay_lines from anon;
