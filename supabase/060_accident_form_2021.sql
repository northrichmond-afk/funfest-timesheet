-- Fun Fest Hub — migration 060: accident form follows the "Accident / Incident / near miss Form (2021)"
-- Run once in Supabase (after 059): SQL Editor → New query → paste → Run. Safe to run again.
-- New questions: who was involved (child / adult / member of staff), date of birth, events leading up to it,
-- head-bump monitoring and confirming the NHS information was shared, staff / witness signature, manager name and
-- signature, parent's comments, and the office-use part (reportable to Ofsted, to RIDDOR, action taken).
-- Older forms keep their injury / treated by / how the parent was told answers (still shown on them).

alter table accident_reports add column if not exists involved text not null default 'Child';
alter table accident_reports drop constraint if exists accident_reports_involved_check;
alter table accident_reports add constraint accident_reports_involved_check check (involved in ('Child', 'Adult', 'Member of staff'));
alter table accident_reports add column if not exists date_of_birth date;
alter table accident_reports add column if not exists lead_up text;
alter table accident_reports add column if not exists head_monitoring text;
alter table accident_reports add column if not exists head_info_shared boolean not null default false;
alter table accident_reports add column if not exists staff_signature text;
alter table accident_reports add column if not exists staff_signed_at timestamptz;
alter table accident_reports add column if not exists manager_name text;
alter table accident_reports add column if not exists manager_signature text;
alter table accident_reports add column if not exists manager_signed_at timestamptz;
alter table accident_reports add column if not exists parent_comments text;
alter table accident_reports add column if not exists ofsted_reportable boolean;
alter table accident_reports add column if not exists riddor_reportable boolean;
alter table accident_reports add column if not exists office_action text;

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
    -- a signed form's details are fixed (admins can still add the manager / office-use part and file it)
    if old.signed_at is not null and (
         new.child_name is distinct from old.child_name or new.occurred_at is distinct from old.occurred_at
      or new.what_happened is distinct from old.what_happened or new.injury is distinct from old.injury
      or new.first_aid is distinct from old.first_aid or new.lead_up is distinct from old.lead_up) then
      raise exception 'This accident form has been signed and its details can no longer be changed';
    end if;
    if new.parent_signature is not null and old.signed_at is null then new.signed_at := now(); end if;
    if new.staff_signature is distinct from old.staff_signature then new.staff_signed_at := case when new.staff_signature is null then null else now() end; end if;
    if new.manager_signature is distinct from old.manager_signature then new.manager_signed_at := case when new.manager_signature is null then null else now() end; end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

-- What the parent reads at collection in the staff app: children's forms, without signatures or the office-use part
create or replace function staff_accidents_unsigned(p_club text, p_names text[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not staff_scan_club_ok(p_club) then raise exception 'Not allowed for this club'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'involved', a.involved, 'child_name', a.child_name,
      'child_age_group', a.child_age_group, 'date_of_birth', a.date_of_birth, 'occurred_at', a.occurred_at, 'location', a.location,
      'lead_up', a.lead_up, 'what_happened', a.what_happened, 'injury', a.injury, 'first_aid', a.first_aid,
      'head_monitoring', a.head_monitoring, 'head_info_shared', a.head_info_shared,
      'treated_by', a.treated_by, 'witnesses', a.witnesses) order by a.occurred_at)
    from accident_reports a
    where a.org_id = current_org_id() and a.club = p_club and a.signed_at is null and a.involved = 'Child'
      and exists (select 1 from unnest(p_names) n where accident_name_match(a.child_name, n))), '[]'::jsonb);
end $$;
revoke all on function staff_accidents_unsigned(text, text[]) from public, anon;
grant execute on function staff_accidents_unsigned(text, text[]) to authenticated;

-- Signing at collection now takes the parent's comments too
drop function if exists staff_sign_accidents(text, uuid[], text, text);
create or replace function staff_sign_accidents(p_club text, p_ids uuid[], p_parent text, p_signature text, p_comments text default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'Not allowed for this club'; end if;
  if coalesce(btrim(p_parent), '') = '' or coalesce(p_signature, '') !~ '^data:image/' then
    raise exception 'The accident form needs the parent’s name and signature';
  end if;
  perform set_config('ff.accident_sign', '1', true);
  perform set_config('ff.accident_parent', btrim(p_parent), true);
  perform set_config('ff.accident_sig', p_signature, true);
  perform set_config('ff.accident_comments', coalesce(btrim(p_comments), ''), true);
  update accident_reports set updated_at = now()   -- the guard sets the parent's fields
  where org_id = current_org_id() and club = p_club and id = any(p_ids) and signed_at is null;
  get diagnostics n = row_count;
  perform set_config('ff.accident_sign', '', true);
  perform set_config('ff.accident_sig', '', true);
  return n;
end $$;
revoke all on function staff_sign_accidents(text, uuid[], text, text, text) from public, anon;
grant execute on function staff_sign_accidents(text, uuid[], text, text, text) to authenticated;
