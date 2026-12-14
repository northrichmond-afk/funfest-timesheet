-- Fun Fest Hub — migration 058: the parent signs a child's accident form when the child is signed out
-- Run once in Supabase (after 057): SQL Editor → New query → paste → Run. Safe to run again.
-- When a child leaves (QR scan or tap, admin register or staff app), any unsigned accident form for that child at the
-- club is shown with the register entry; one signature signs both. Admins sign forms directly (RLS as before). Staff
-- with the Children permission at the club use these two functions, since they can't otherwise read or sign forms
-- they didn't write: staff_accidents_unsigned() lists the forms for the children leaving, staff_sign_accidents()
-- signs them (parent name, signature, staff member present). The guard lets only that function set the signing fields.

-- 'Ava  PATEL ' → 'ava patel'
create or replace function accident_name_key(p text) returns text
language sql immutable as $$ select lower(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')) $$;

-- A form is for this child when the names match, or every word of the form's name (two or more) is in the child's name
create or replace function accident_name_match(p_form text, p_child text) returns boolean
language sql immutable as $$
  select accident_name_key(p_form) = accident_name_key(p_child)
    or (array_length(string_to_array(accident_name_key(p_form), ' '), 1) >= 2
        and string_to_array(accident_name_key(p_form), ' ') <@ string_to_array(accident_name_key(p_child), ' '))
$$;

create or replace function accident_reports_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.reported_by := coalesce(new.reported_by, current_staff_id());
    if not is_admin() then
      new.reported_by := current_staff_id();
      new.parent_name := null; new.parent_signature := null; new.signed_at := null; new.witnessed_by := null;
      new.pdf_synced_at := null; new.pdf_path := null;
    end if;
  else
    if not is_admin() and coalesce(current_setting('ff.accident_sign', true), '') = '1' and old.signed_at is null then
      -- staff signing the parent in at collection (staff_sign_accidents): only the signing fields change
      new.reported_by := old.reported_by; new.pdf_synced_at := old.pdf_synced_at; new.pdf_path := old.pdf_path;
      new.child_name := old.child_name; new.occurred_at := old.occurred_at; new.what_happened := old.what_happened;
      new.injury := old.injury; new.first_aid := old.first_aid; new.club := old.club; new.org_id := old.org_id;
    elsif not is_admin() then
      -- staff may correct their own report only until it is signed, and can't sign it themselves
      if old.signed_at is not null then raise exception 'This accident form has been signed and can no longer be changed'; end if;
      new.reported_by := old.reported_by;
      new.parent_name := old.parent_name; new.parent_signature := old.parent_signature;
      new.signed_at := old.signed_at; new.witnessed_by := old.witnessed_by;
      new.pdf_synced_at := old.pdf_synced_at; new.pdf_path := old.pdf_path;
    end if;
    -- a signed form's details are fixed (admins can still file it)
    if old.signed_at is not null and (
         new.child_name is distinct from old.child_name or new.occurred_at is distinct from old.occurred_at
      or new.what_happened is distinct from old.what_happened or new.injury is distinct from old.injury
      or new.first_aid is distinct from old.first_aid) then
      raise exception 'This accident form has been signed and its details can no longer be changed';
    end if;
    if new.parent_signature is not null and old.signed_at is null then new.signed_at := now(); end if;
    new.updated_at := now();
  end if;
  return new;
end $$;


create or replace function staff_accidents_unsigned(p_club text, p_names text[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not staff_scan_club_ok(p_club) then raise exception 'Not allowed for this club'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'child_name', a.child_name, 'child_age_group', a.child_age_group,
      'occurred_at', a.occurred_at, 'location', a.location, 'what_happened', a.what_happened, 'injury', a.injury,
      'first_aid', a.first_aid, 'treated_by', a.treated_by, 'witnesses', a.witnesses) order by a.occurred_at)
    from accident_reports a
    where a.org_id = current_org_id() and a.club = p_club and a.signed_at is null
      and exists (select 1 from unnest(p_names) n where accident_name_match(a.child_name, n))), '[]'::jsonb);
end $$;
revoke all on function staff_accidents_unsigned(text, text[]) from public, anon;
grant execute on function staff_accidents_unsigned(text, text[]) to authenticated;

create or replace function staff_sign_accidents(p_club text, p_ids uuid[], p_parent text, p_signature text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'Not allowed for this club'; end if;
  if coalesce(btrim(p_parent), '') = '' or coalesce(p_signature, '') !~ '^data:image/' then
    raise exception 'The accident form needs the parent’s name and signature';
  end if;
  perform set_config('ff.accident_sign', '1', true);
  update accident_reports set parent_name = btrim(p_parent), parent_signature = p_signature, witnessed_by = current_staff_id()
  where org_id = current_org_id() and club = p_club and id = any(p_ids) and signed_at is null;
  get diagnostics n = row_count;
  perform set_config('ff.accident_sign', '', true);
  return n;
end $$;
revoke all on function staff_sign_accidents(text, uuid[], text, text) from public, anon;
grant execute on function staff_sign_accidents(text, uuid[], text, text) to authenticated;
