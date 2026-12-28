-- Fun Fest Hub — migration 102: accident forms: the parent signs from an emailed link; staff can correct the form
-- Run once in Supabase (after 101): SQL Editor → New query → paste → Run. Safe to run again.
-- 1) 📧 Email parent to sign (Dashboard › Accident forms): a private link to this one form (app/parent/). No login. The
--    parent reads it, can add comments, and signs. The link works until it's signed, for 14 days, or until a new one is
--    sent; only its hash is kept here.
-- 2) Staff asked to sign as witness (101) can correct the answers before signing, except the name, the date of birth and
--    the manager and office part. The answers as they were are kept (witness_changes) and shown to admins.
-- Both sign what they were shown: if the form changed meanwhile they're asked to read it again (accident_form_json, v).

alter table accident_reports add column if not exists witness_changes jsonb not null default '[]'::jsonb;   -- [{at, by, before: {column: answer}}]
alter table accident_reports add column if not exists parent_link_hash text;
alter table accident_reports add column if not exists parent_link_email text;
alter table accident_reports add column if not exists parent_link_at timestamptz;
alter table accident_reports add column if not exists parent_link_by uuid references staff(id) on delete set null;
alter table accident_reports add column if not exists parent_link_expires timestamptz;
alter table accident_reports add column if not exists parent_signed_online boolean not null default false;
create unique index if not exists accident_reports_parent_link on accident_reports (parent_link_hash) where parent_link_hash is not null;

create or replace function accident_reports_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare wc jsonb; was jsonb; witness boolean := coalesce(current_setting('ff.witness_sign', true), '') = '1';
  link boolean := coalesce(current_setting('ff.parent_link', true), '') = '1';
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
      new.parent_link_hash := null; new.parent_link_email := null; new.parent_link_at := null; new.parent_link_by := null; new.parent_link_expires := null;
    end if;
    new.staff_signed_by := null; new.witness_changes := '[]'; new.parent_signed_online := false;
    if new.staff_signature is not null then new.staff_signed_at := now(); end if;
    if new.manager_signature is not null then new.manager_signed_at := now(); end if;
  else
    if witness then
      -- the member of staff who was asked signs as staff / witness (staff_witness_sign), also after the parent has:
      -- only that signature changes, and the answers they corrected (never the name, date of birth or the manager's part)
      if old.staff_signature is not null or old.witness_asked_id is distinct from current_staff_id() then raise exception 'You haven''t been asked to sign this form'; end if;
      new := old;
      new.staff_signature := current_setting('ff.witness_sig', true);
      new.staff_signed_by := current_staff_id();
      wc := coalesce(nullif(current_setting('ff.witness_changes', true), ''), '{}')::jsonb;
      if wc ? 'involved' then new.involved := wc->>'involved'; end if;
      if wc ? 'child_age_group' then new.child_age_group := wc->>'child_age_group'; end if;
      if wc ? 'occurred_at' then new.occurred_at := (wc->>'occurred_at')::timestamptz; end if;
      if wc ? 'location' then new.location := wc->>'location'; end if;
      if wc ? 'lead_up' then new.lead_up := wc->>'lead_up'; end if;
      if wc ? 'what_happened' then new.what_happened := wc->>'what_happened'; end if;
      if wc ? 'body_map' then new.body_map := coalesce(nullif(wc->'body_map', 'null'), '[]'); end if;
      if wc ? 'first_aid' then new.first_aid := wc->>'first_aid'; end if;
      if wc ? 'head_monitoring' then new.head_monitoring := wc->>'head_monitoring'; end if;
      if wc ? 'head_info_shared' then new.head_info_shared := coalesce((wc->>'head_info_shared')::boolean, false); end if;
      if wc ? 'witnesses' then new.witnesses := wc->>'witnesses'; end if;
      -- what they changed is kept: the answer before, for the admins
      select jsonb_object_agg(o.key, o.value) into was from jsonb_each(to_jsonb(old)) o
        where o.key in ('involved', 'child_age_group', 'occurred_at', 'location', 'lead_up', 'what_happened', 'body_map', 'first_aid', 'head_monitoring', 'head_info_shared', 'witnesses')
          and o.value is distinct from to_jsonb(new)->o.key;
      if was is not null then new.witness_changes := old.witness_changes || jsonb_build_object('at', now(), 'by', current_staff_id(), 'before', was); end if;
    elsif (link or not is_admin()) and coalesce(current_setting('ff.accident_sign', true), '') = '1' and old.signed_at is null then
      -- staff signing the parent in at collection (staff_sign_accidents): only the parent's fields change
      new := old;
      new.parent_name := current_setting('ff.accident_parent', true);
      new.parent_signature := current_setting('ff.accident_sig', true);
      new.parent_comments := nullif(current_setting('ff.accident_comments', true), '');
      new.witnessed_by := case when link then null else current_staff_id() end;
      new.parent_signed_online := link;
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
      new.witness_changes := old.witness_changes; new.parent_signed_online := old.parent_signed_online;
      new.parent_link_hash := old.parent_link_hash; new.parent_link_email := old.parent_link_email; new.parent_link_at := old.parent_link_at;
      new.parent_link_by := old.parent_link_by; new.parent_link_expires := old.parent_link_expires;
    end if;
    -- signed again on the form itself: no longer the signature of the person who was asked
    if not witness then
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
      if not is_admin() and not witness then raise exception 'This accident form has been signed and its details can no longer be changed'; end if;
      new.edited_after_signing_at := now();
      new.edited_after_signing_by := current_staff_id();
      new.pdf_synced_at := null;   -- file the PDF again
    end if;
    -- the parent's signature stays as signed
    if old.signed_at is not null then
      new.parent_name := old.parent_name; new.parent_signature := old.parent_signature;
      new.parent_comments := old.parent_comments; new.signed_at := old.signed_at; new.witnessed_by := old.witnessed_by;
      new.parent_signed_online := old.parent_signed_online;
    end if;
    if new.parent_signature is not null and old.signed_at is null then new.signed_at := now(); end if;
    if new.staff_signature is distinct from old.staff_signature then new.staff_signed_at := case when new.staff_signature is null then null else now() end; end if;
    if new.manager_signature is distinct from old.manager_signature then new.manager_signed_at := case when new.manager_signature is null then null else now() end; end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

-- The form as staff and parents read it (never the parent's or the manager's part). Not callable from the app.
create or replace function accident_form_json(a accident_reports) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('involved', a.involved, 'child_name', a.child_name, 'child_age_group', a.child_age_group,
    'date_of_birth', a.date_of_birth, 'occurred_at', a.occurred_at, 'location', a.location, 'lead_up', a.lead_up,
    'what_happened', a.what_happened, 'injury', a.injury, 'first_aid', a.first_aid, 'head_monitoring', a.head_monitoring,
    'head_info_shared', a.head_info_shared, 'treated_by', a.treated_by, 'witnesses', a.witnesses, 'body_map', a.body_map)
$$;

create or replace function staff_witness_forms() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(accident_form_json(a) || jsonb_build_object('id', a.id, 'club', coalesce(c.label, c.name, a.club),
      'parent_signed', a.signed_at is not null, 'v', md5(accident_form_json(a)::text)) order by a.occurred_at), '[]'::jsonb)
  from accident_reports a left join clubs c on c.org_id = a.org_id and c.slug = a.club
  where a.org_id = current_org_id() and a.witness_asked_id = current_staff_id() and a.staff_signature is null
$$;

drop function if exists staff_witness_sign(uuid, text);
create or replace function staff_witness_sign(p_form uuid, p_signature text, p_changes jsonb default null, p_v text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a accident_reports; c jsonb := coalesce(p_changes, '{}'::jsonb);
begin
  if coalesce(p_signature, '') not like 'data:image/png;base64,%' or length(p_signature) > 500000 then raise exception 'Please sign in the box'; end if;
  select * into a from accident_reports
    where id = p_form and org_id = current_org_id() and witness_asked_id = current_staff_id() and staff_signature is null for update;
  if not found then raise exception 'This form has already been signed, or somebody else has been asked'; end if;
  if p_v is not null and p_v <> md5(accident_form_json(a)::text) then raise exception 'The office has changed this form since you opened it. Please close it, open it again and read it'; end if;
  if jsonb_typeof(c) <> 'object' or length(c::text) > 60000 then raise exception 'These changes can''t be saved'; end if;
  if c ? 'what_happened' and btrim(coalesce(c->>'what_happened', '')) = '' then raise exception 'Please fill in the details of the accident'; end if;
  if c ? 'lead_up' and btrim(coalesce(c->>'lead_up', '')) = '' then raise exception 'Please explain the events leading up to it'; end if;
  if c ? 'occurred_at' and (c->>'occurred_at') is null then raise exception 'Please give the date and time'; end if;
  if c ? 'involved' and coalesce(c->>'involved', '') not in ('Child', 'Adult', 'Member of staff') then raise exception 'Please say who was involved'; end if;
  if c ? 'body_map' and jsonb_typeof(c->'body_map') not in ('array', 'null') then raise exception 'These changes can''t be saved'; end if;
  perform set_config('ff.witness_sign', '1', true);
  perform set_config('ff.witness_sig', p_signature, true);
  perform set_config('ff.witness_changes', c::text, true);
  update accident_reports set updated_at = now() where id = a.id;   -- the guard makes the changes
  perform set_config('ff.witness_sign', '', true);
end $$;

-- Admins: a new private link for the parent (the one sent before stops working). Returns the token, kept nowhere.
create or replace function admin_accident_parent_link(p_form uuid, p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare t text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update accident_reports set parent_link_hash = encode(sha256(convert_to(t, 'UTF8')), 'hex'), parent_link_email = nullif(btrim(p_email), ''),
      parent_link_at = now(), parent_link_by = current_staff_id(), parent_link_expires = now() + interval '14 days'
    where id = p_form and org_id = current_org_id() and signed_at is null;
  if not found then raise exception 'This form isn''t there any more, or the parent has already signed it'; end if;
  return t;
end $$;

-- The parent's page (no login): only with the link's own token
create or replace function accident_parent_get(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when a.signed_at is not null then jsonb_build_object('state', 'signed', 'club', coalesce(c.name, ''))
      when a.parent_link_expires < now() then jsonb_build_object('state', 'expired', 'club', coalesce(c.name, ''))
      else jsonb_build_object('state', 'open', 'club', coalesce(c.name, ''), 'form', accident_form_json(a), 'v', md5(accident_form_json(a)::text)) end
  from accident_reports a left join clubs c on c.org_id = a.org_id and c.slug = a.club
  where length(p_token) = 64 and a.parent_link_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;

create or replace function accident_parent_sign(p_token text, p_name text, p_signature text, p_comments text, p_v text) returns void
language plpgsql security definer set search_path = public as $$
declare a accident_reports;
begin
  select * into a from accident_reports where length(p_token) = 64 and parent_link_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') for update;
  if not found then raise exception 'This link isn''t valid any more. Please ask the club for a new one'; end if;
  if a.signed_at is not null then raise exception 'This form has already been signed. Thank you'; end if;
  if a.parent_link_expires < now() then raise exception 'This link has expired. Please ask the club for a new one'; end if;
  if btrim(coalesce(p_name, '')) = '' or length(p_name) > 200 then raise exception 'Please type your name'; end if;
  if coalesce(p_signature, '') not like 'data:image/png;base64,%' or length(p_signature) > 500000 then raise exception 'Please sign in the box'; end if;
  if length(coalesce(p_comments, '')) > 4000 then raise exception 'Your comments are too long'; end if;
  if p_v is distinct from md5(accident_form_json(a)::text) then raise exception 'The club has changed this form since you opened it. Please reload the page and read it again'; end if;
  perform set_config('ff.accident_sign', '1', true);
  perform set_config('ff.parent_link', '1', true);
  perform set_config('ff.accident_parent', btrim(p_name), true);
  perform set_config('ff.accident_sig', p_signature, true);
  perform set_config('ff.accident_comments', btrim(coalesce(p_comments, '')), true);
  update accident_reports set updated_at = now() where id = a.id;   -- the guard sets the parent's fields
  perform set_config('ff.accident_sign', '', true);
  perform set_config('ff.parent_link', '', true);
end $$;

revoke all on function accident_form_json(accident_reports), staff_witness_forms(), staff_witness_sign(uuid, text, jsonb, text),
  admin_accident_parent_link(uuid, text) from public, anon, authenticated;
grant execute on function staff_witness_forms(), staff_witness_sign(uuid, text, jsonb, text), admin_accident_parent_link(uuid, text) to authenticated;
revoke all on function accident_parent_get(text), accident_parent_sign(text, text, text, text, text) from public;
grant execute on function accident_parent_get(text), accident_parent_sign(text, text, text, text, text) to anon, authenticated;
