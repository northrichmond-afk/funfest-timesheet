-- Fun Fest Hub — migration 073: details kept about a child between forms (first: date of birth)
-- When an accident form is saved for a child picked from the day's booked children (register key), their date of
-- birth is kept here, and filled in next time a form is started for that child. Admins of the franchisee only.
-- Run once in Supabase (after 072). Safe to run again.

create table if not exists child_details (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  club text not null,
  child_key text not null,
  child_name text,
  date_of_birth date,
  updated_at timestamptz not null default now(),
  updated_by text,
  unique (org_id, club, child_key)
);
alter table child_details enable row level security;
drop policy if exists child_details_admin on child_details;
create policy child_details_admin on child_details for all to authenticated
  using ((select is_admin())) with check ((select is_admin()));
drop policy if exists child_details_org on child_details;
create policy child_details_org on child_details as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
