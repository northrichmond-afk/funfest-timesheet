-- Fun Fest Hub — migration 087: children's contacts and collection password, from head office's registers
-- Run once in Supabase (after 086): SQL Editor → New query → paste → Run. Safe to run again.
-- Filled by the ⭐ Booking Data Sync bookmark: the parent / guardian, the emergency contacts and the security word the
-- parent gave when booking, shown on the Register's 👪 Parents pop-up. Kept apart from child_details so the lists that
-- read that table never carry a password. Admins of the franchisee only; head office's copy always wins.

create table if not exists child_contacts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  club text not null,
  child_key text not null,             -- as on the Register: the booking site's child id, else the name
  child_name text,
  parent_email text,                   -- who booked: finds the child when they were added again under a new id
  contacts jsonb not null default '[]'::jsonb,   -- [{kind: 'parent' | 'emergency', name, phone, relationship, legal}]
  security_word text,
  read_at timestamptz,                 -- when head office's details were last read (null: not found there yet)
  tries int not null default 0,        -- times the child's day was read without finding them
  updated_by text,
  unique (org_id, club, child_key)
);
create index if not exists child_contacts_email_idx on child_contacts (org_id, club, parent_email);
alter table child_contacts enable row level security;
revoke all on child_contacts from anon;
drop policy if exists child_contacts_admin on child_contacts;
create policy child_contacts_admin on child_contacts for all to authenticated
  using ((select is_admin())) with check ((select is_admin()));
drop policy if exists child_contacts_org on child_contacts;
create policy child_contacts_org on child_contacts as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));

-- Deleting a club deletes its children's contacts too
create or replace function club_contacts_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from child_contacts where org_id = old.org_id and club = old.slug;
  return null;
end $$;
revoke all on function club_contacts_delete() from public, anon, authenticated;
drop trigger if exists club_contacts_delete on clubs;
create trigger club_contacts_delete after delete on clubs for each row execute function club_contacts_delete();
