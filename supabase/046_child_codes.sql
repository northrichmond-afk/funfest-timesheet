-- Fun Fest Hub — migration 046: QR check-in codes for children (Dashboard › Attending children › 📷 Scan)
-- Run once in Supabase (after 045): SQL Editor → New query → paste → Run. Safe to run again.
-- One code per child per club, kept for every future booking. The QR holds only this random code, never a name.
-- Scanning a code opens the same Arrived / Departed step as tapping the child in the register.
create table if not exists child_codes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  club text not null,
  child_key text not null,              -- the booking system's child id (or the name when there is none), as on the register
  child_name text not null,
  code text not null unique,            -- random, 12 characters
  parent_email text,
  sent_at timestamptz,                  -- last emailed to the parent
  created_at timestamptz not null default now(),
  unique (org_id, club, child_key)
);
alter table child_codes enable row level security;
drop policy if exists child_codes_admin on child_codes;
create policy child_codes_admin on child_codes for all to authenticated
  using ((select is_admin())) with check ((select is_admin()));
drop policy if exists child_codes_org on child_codes;
create policy child_codes_org on child_codes as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on child_codes from anon;
