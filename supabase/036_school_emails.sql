-- Fun Fest Hub — migration 036: School emails (Admin › Info) get a separate Notes field
-- Run once in Supabase (after 035): SQL Editor → New query → paste → Run. Safe to run again.
-- "contact" now holds only the person to write to (used for "Dear …" in emails); notes go in "notes".
-- Existing rows: the old short note (status) moves to notes, and a contact that is really a note
-- (more than three words, or "no answer") moves to notes too. Nothing is deleted.
alter table useful_contacts add column if not exists notes text;

update useful_contacts set
  notes = nullif(concat_ws('; ',
            nullif(trim(status), ''),
            case when contact is not null and (array_length(regexp_split_to_array(trim(contact), '\s+'), 1) > 3 or contact ~* '^\s*no answer')
                  and lower(trim(contact)) is distinct from lower(trim(status))
                 then trim(contact) end), ''),
  contact = case when contact is not null and (array_length(regexp_split_to_array(trim(contact), '\s+'), 1) > 3 or contact ~* '^\s*no answer')
                 then null else contact end,
  status = null,
  updated_at = now()
where notes is null and (status is not null or contact is not null);
