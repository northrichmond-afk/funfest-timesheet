-- Fun Fest Timesheet — migration 030: credit given to parents (Payments › Credits)
-- Run once in Supabase (after 029): SQL Editor → New query → paste → Run. Safe to run again.
--
-- One row per event, kept as a history: 'given' adds to the parent's credit, 'used' (against an order)
-- and 'cancelled' take it away. Credit is in £, in days, or both. Days are turned into £ when used,
-- at the £-per-day value (recon_settings.credit_day_value, which the admin can change each time).
-- Rows with review = true were found in the sent emails and wait for an admin to check them:
-- they don't count until accepted. Admins only, each franchisee sees its own.
create table if not exists parent_credits (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  parent_email text not null check (parent_email = lower(trim(parent_email)) and parent_email <> ''),
  parent_name text,
  children text,
  kind text not null check (kind in ('given', 'used', 'cancelled')),
  gbp numeric(10,2) not null default 0 check (gbp >= 0),
  days numeric(6,2) not null default 0 check (days >= 0),
  day_value numeric(10,2),             -- 'used' days: the £ per day they were valued at
  reason text,
  given_on date not null default current_date,
  site text,                           -- 'used': the order it went against
  order_id int,
  order_number text,
  review boolean not null default false,
  source text not null default 'admin', -- 'admin' or 'email' (found in the sent folder)
  source_ref text,                      -- e.g. the email's date and subject
  created_by uuid references staff(id),
  created_at timestamptz not null default now()
);
create index if not exists parent_credits_parent on parent_credits (org_id, parent_email);
create index if not exists parent_credits_order on parent_credits (org_id, site, order_id) where kind = 'used';
alter table parent_credits enable row level security;
drop policy if exists parent_credits_admin on parent_credits;
create policy parent_credits_admin on parent_credits for all to authenticated
  using ((select is_admin())) with check ((select is_admin()));
drop policy if exists parent_credits_org on parent_credits;
create policy parent_credits_org on parent_credits as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on parent_credits from anon;

-- £ value of one day of credit (the admin can change it, and each use)
alter table recon_settings add column if not exists credit_day_value numeric(10,2) not null default 40;
