-- Fun Fest Timesheet — migration 029: useful contacts (schools, nurseries …) on Admin › Info
-- Run once in Supabase (after 028): SQL Editor → New query → paste → Run. Safe to run again.
-- Admins only, each franchisee sees its own list. The contacts live here, not in the code (the repo is public).
create table if not exists useful_contacts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  name text not null,          -- e.g. the school
  phone text,
  contact text,                -- who to ask for, or notes from the call
  email text,                  -- one or more addresses, separated by / , or ;
  status text,                 -- short note, e.g. "no answer", "too far"
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists useful_contacts_org on useful_contacts (org_id, lower(name));
alter table useful_contacts enable row level security;
drop policy if exists useful_contacts_admin on useful_contacts;
create policy useful_contacts_admin on useful_contacts for all to authenticated
  using ((select is_admin())) with check ((select is_admin()));
drop policy if exists useful_contacts_org on useful_contacts;
create policy useful_contacts_org on useful_contacts as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on useful_contacts from anon;
