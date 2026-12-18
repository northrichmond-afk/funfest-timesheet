-- Fun Fest Hub — migration 063: admins can edit an accident form after the parent has signed it
-- Run once in Supabase (after 062): SQL Editor → New query → paste → Run. Safe to run again.
-- Before, a signed form's details were fixed. Now an admin can correct them (Edit on Dashboard › Accident forms ›
-- Signed); the parent's signature, name and comments stay as they were, and the form records who changed it and
-- when (edited_after_signing_at / _by), shown on the form and its PDF. Staff still can't change a signed form.

alter table accident_reports add column if not exists edited_after_signing_at timestamptz;
alter table accident_reports add column if not exists edited_after_signing_by uuid references staff(id) on delete set null;

create or replace function accident_reports_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.reported_by := coalesce(new.reported_by, current_staff_id());
    if not is_admin() then
      new.reported_by := current_staff_id();
      new.parent_name := null; new.parent_signature := null; new.signed_at := null; new.witnessed_by := null;
      new.parent_comments := null; new.manager_name := null; new.manager_signature := null;
      new.ofsted_reportable := null; new.riddor_reportable := null; new.office_action := null;
      new.pdf_synced_at := null; new.pdf_path := null;
    end if;
    if new.staff_signature is not null then new.staff_signed_at := now(); end if;
    if new.manager_signature is not null then new.manager_signed_at := now(); end if;
  else
    if not is_admin() and coalesce(current_setting('ff.accident_sign', true), '') = '1' and old.signed_at is null then
      -- staff signing the parent in at collection (staff_sign_accidents): only the parent's fields change
      new := old;
      new.parent_name := current_setting('ff.accident_parent', true);
      new.parent_signature := current_setting('ff.accident_sig', true);
      new.parent_comments := nullif(current_setting('ff.accident_comments', true), '');
      new.witnessed_by := current_staff_id();
    elsif not is_admin() then
      -- staff may correct their own report only until it is signed, and can't sign it for the parent or manager
      if old.signed_at is not null then raise exception 'This accident form has been signed and can no longer be changed'; end if;
      new.reported_by := old.reported_by;
      new.parent_name := old.parent_name; new.parent_signature := old.parent_signature; new.parent_comments := old.parent_comments;
      new.signed_at := old.signed_at; new.witnessed_by := old.witnessed_by;
      new.manager_name := old.manager_name; new.manager_signature := old.manager_signature; new.manager_signed_at := old.manager_signed_at;
      new.ofsted_reportable := old.ofsted_reportable; new.riddor_reportable := old.riddor_reportable; new.office_action := old.office_action;
      new.pdf_synced_at := old.pdf_synced_at; new.pdf_path := old.pdf_path;
    end if;
    -- a signed form's details: only an admin can change them, and the change is recorded (who and when),
    -- shown on the form and its PDF as "edited after the parent signed"
    if old.signed_at is not null and (
         new.child_name is distinct from old.child_name or new.occurred_at is distinct from old.occurred_at
      or new.what_happened is distinct from old.what_happened or new.injury is distinct from old.injury
      or new.first_aid is distinct from old.first_aid or new.lead_up is distinct from old.lead_up
      or new.location is distinct from old.location or new.date_of_birth is distinct from old.date_of_birth
      or new.involved is distinct from old.involved or new.witnesses is distinct from old.witnesses
      or new.head_monitoring is distinct from old.head_monitoring or new.head_info_shared is distinct from old.head_info_shared
      or new.body_map is distinct from old.body_map) then
      if not is_admin() then raise exception 'This accident form has been signed and its details can no longer be changed'; end if;
      new.edited_after_signing_at := now();
      new.edited_after_signing_by := current_staff_id();
      new.pdf_synced_at := null;   -- file the PDF again
    end if;
    -- the parent's signature stays as signed
    if old.signed_at is not null then
      new.parent_name := old.parent_name; new.parent_signature := old.parent_signature;
      new.parent_comments := old.parent_comments; new.signed_at := old.signed_at; new.witnessed_by := old.witnessed_by;
    end if;
    if new.parent_signature is not null and old.signed_at is null then new.signed_at := now(); end if;
    if new.staff_signature is distinct from old.staff_signature then new.staff_signed_at := case when new.staff_signature is null then null else now() end; end if;
    if new.manager_signature is distinct from old.manager_signature then new.manager_signed_at := case when new.manager_signature is null then null else now() end; end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

