-- Fun Fest Hub — migration 101: asking a member of staff to sign an accident form as staff / witness
-- Run once in Supabase (after 100): SQL Editor → New query → paste → Run. Safe to run again.
-- Dashboard › Accident forms › ✍️ Ask staff to sign: an admin asks one person (witness_asked_id). Accident forms are for
-- admins only; as an exception that person sees this one form in the staff app and signs it from anywhere (no shift or
-- location needed), until it's signed or somebody else is asked. They can't change anything else on it, and don't see
-- the parent's or the manager's part.

alter table accident_reports add column if not exists witness_asked_id uuid references staff(id) on delete set null;
alter table accident_reports add column if not exists witness_asked_at timestamptz;
alter table accident_reports add column if not exists witness_asked_by uuid references staff(id) on delete set null;
alter table accident_reports add column if not exists staff_signed_by uuid references staff(id) on delete set null;   -- set when signed through the staff app
create index if not exists accident_reports_witness on accident_reports (witness_asked_id) where staff_signature is null;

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
      new.witness_asked_id := null; new.witness_asked_at := null; new.witness_asked_by := null;
    end if;
    new.staff_signed_by := null;
    if new.staff_signature is not null then new.staff_signed_at := now(); end if;
    if new.manager_signature is not null then new.manager_signed_at := now(); end if;
  else
    if coalesce(current_setting('ff.witness_sign', true), '') = '1' then
      -- the member of staff who was asked signs as staff / witness (staff_witness_sign), also after the parent has:
      -- only that signature changes
      if old.staff_signature is not null or old.witness_asked_id is distinct from current_staff_id() then raise exception 'You haven''t been asked to sign this form'; end if;
      new := old;
      new.staff_signature := current_setting('ff.witness_sig', true);
      new.staff_signed_by := current_staff_id();
    elsif not is_admin() and coalesce(current_setting('ff.accident_sign', true), '') = '1' and old.signed_at is null then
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
      new.witness_asked_id := old.witness_asked_id; new.witness_asked_at := old.witness_asked_at; new.witness_asked_by := old.witness_asked_by;
    end if;
    -- signed again on the form itself: no longer the signature of the person who was asked
    if coalesce(current_setting('ff.witness_sign', true), '') <> '1' then
      new.staff_signed_by := case when new.staff_signature is distinct from old.staff_signature then null else old.staff_signed_by end;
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

-- Admins: ask this person (again, or instead of the one asked before)
create or replace function admin_ask_witness(p_form uuid, p_staff uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if not exists (select 1 from staff where id = p_staff and org_id = current_org_id() and status in ('invited', 'active')) then
    raise exception 'Pick someone who can sign in to the staff app (Active or Invited)';
  end if;
  update accident_reports set witness_asked_id = p_staff, witness_asked_at = now(), witness_asked_by = current_staff_id()
    where id = p_form and org_id = current_org_id() and staff_signature is null;
  if not found then raise exception 'This form isn''t there any more, or staff have already signed it'; end if;
end $$;

-- Staff app: the forms this person has been asked to sign (never the parent's or the manager's part)
create or replace function staff_witness_forms() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'club', coalesce(c.label, c.name, a.club), 'involved', a.involved, 'child_name', a.child_name,
      'child_age_group', a.child_age_group, 'date_of_birth', a.date_of_birth, 'occurred_at', a.occurred_at, 'location', a.location,
      'lead_up', a.lead_up, 'what_happened', a.what_happened, 'injury', a.injury, 'first_aid', a.first_aid,
      'head_monitoring', a.head_monitoring, 'head_info_shared', a.head_info_shared, 'treated_by', a.treated_by,
      'witnesses', a.witnesses, 'body_map', a.body_map) order by a.occurred_at), '[]'::jsonb)
  from accident_reports a left join clubs c on c.org_id = a.org_id and c.slug = a.club
  where a.org_id = current_org_id() and a.witness_asked_id = current_staff_id() and a.staff_signature is null
$$;

create or replace function staff_witness_sign(p_form uuid, p_signature text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(p_signature, '') not like 'data:image/png;base64,%' or length(p_signature) > 500000 then raise exception 'Please sign in the box'; end if;
  perform set_config('ff.witness_sign', '1', true);
  perform set_config('ff.witness_sig', p_signature, true);
  update accident_reports set updated_at = now()   -- the guard sets the signature
    where id = p_form and org_id = current_org_id() and witness_asked_id = current_staff_id() and staff_signature is null;
  if not found then raise exception 'This form has already been signed, or somebody else has been asked'; end if;
  perform set_config('ff.witness_sign', '', true);
end $$;

revoke all on function admin_ask_witness(uuid, uuid), staff_witness_forms(), staff_witness_sign(uuid, text) from public, anon;
grant execute on function admin_ask_witness(uuid, uuid), staff_witness_forms(), staff_witness_sign(uuid, text) to authenticated;
