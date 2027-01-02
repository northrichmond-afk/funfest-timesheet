-- Fun Fest Hub — migration 107: risk assessments for days that are over
-- Run once in Supabase (after 106): SQL Editor → New query → paste → Run. Safe to run again.
--  • risk_save takes the day (p_day; none = today, London). Admins can fill one in for a day that's over; done_at stays
--    the real time it was filled in, so the app shows it as filed late. Everyone else: today only, as before.
--  • risk_sign: admins can add a signature on a later day too (signed_at is the real time).

drop function if exists risk_save(uuid, text, text, text, uuid, jsonb, jsonb, text, text);

create or replace function risk_save(p_id uuid, p_club text, p_activity text, p_key text, p_form uuid, p_checks jsonb, p_risks jsonb, p_notes text, p_signature text, p_day date default null) returns void
language plpgsql security definer set search_path = public as $$
declare x jsonb; list jsonb := '[]'; rs jsonb := '[]'; bad int := 0; me staff; f risk_forms; today date := (now() at time zone 'Europe/London')::date; d date := coalesce(p_day, (now() at time zone 'Europe/London')::date);
begin
  if not safety_club_ok(p_club) then raise exception 'You can fill in a club''s risk assessments only while you''re on shift there, if your role has Safety checks'; end if;
  if d > today then raise exception 'This day hasn''t come yet: it''s filled in on the day'; end if;
  if d < today and not is_admin() then raise exception 'Only an admin can fill one in for a day that''s over'; end if;
  if d < today - 1100 then raise exception 'That day is too long ago'; end if;
  select * into me from staff where id = current_staff_id();
  if p_id is null or coalesce(btrim(p_activity), '') = '' or coalesce(btrim(p_key), '') = '' then raise exception 'Something is missing: please open it again'; end if;
  if p_form is not null then
    select * into f from risk_forms where id = p_form and org_id = current_org_id() and archived_at is null;
    if f.id is null then raise exception 'There''s a newer version of this form: please close this and open it again'; end if;
  end if;
  if coalesce(p_signature, '') not like 'data:image/png;base64,%' or length(p_signature) > 500000 then raise exception 'Please sign in the box'; end if;
  if coalesce(jsonb_typeof(p_checks), '') <> 'array' or jsonb_array_length(p_checks) not between 1 and 20 then raise exception 'Something is missing: please open it again'; end if;
  for x in select e from jsonb_array_elements(p_checks) e loop
    if coalesce(btrim(x ->> 'q'), '') = '' or coalesce(x ->> 'a', '') not in ('yes', 'no', 'na') then raise exception 'Please answer every question'; end if;
    if x ->> 'a' = 'no' then
      if coalesce(btrim(x ->> 'note'), '') = '' then raise exception 'Please say what the problem is'; end if;
      bad := bad + 1;
    end if;
    list := list || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('q', left(btrim(x ->> 'q'), 300), 'a', x ->> 'a', 'note', nullif(left(btrim(coalesce(x ->> 'note', '')), 1000), ''))));
  end loop;
  for x in select e from jsonb_array_elements(case when jsonb_typeof(p_risks) = 'array' then p_risks else '[]' end) e limit 30 loop
    if coalesce(btrim(x ->> 'risk'), '') = '' or coalesce(x ->> 'level', '') not in ('L', 'M', 'H') or coalesce(btrim(x ->> 'action'), '') = '' then raise exception 'For each risk, say what it is, how high, and what you''re doing about it'; end if;
    rs := rs || jsonb_build_array(jsonb_build_object('risk', left(btrim(x ->> 'risk'), 500), 'level', x ->> 'level', 'action', left(btrim(x ->> 'action'), 500)));
  end loop;
  if f.id is null and jsonb_array_length(rs) = 0 then raise exception 'There''s no form for this activity, so please write down at least one risk'; end if;
  insert into risk_records (id, org_id, club, day, activity, activity_key, form_id, form_title, checks, risks, notes, problems, staff_id, staff_name)
    values (p_id, current_org_id(), p_club, d, left(btrim(p_activity), 150), left(btrim(p_key), 150), f.id, f.title, list, rs,
      nullif(left(btrim(coalesce(p_notes, '')), 2000), ''), bad, me.id, me.name)
    on conflict (id) do nothing;
  if found then
    insert into risk_signatures (org_id, record_id, name, signature, added_by) values (current_org_id(), p_id, me.name, p_signature, me.name);
  end if;
end $$;

create or replace function risk_sign(p_id uuid, p_name text, p_signature text) returns void
language plpgsql security definer set search_path = public as $$
declare r risk_records;
begin
  select * into r from risk_records where id = p_id and org_id = current_org_id() for update;
  if r.id is null or not safety_club_ok(r.club) then raise exception 'You can sign a club''s risk assessments only while you''re on shift there, if your role has Safety checks'; end if;
  if r.voided_at is not null then raise exception 'This one is marked as a mistake'; end if;
  if r.day <> (now() at time zone 'Europe/London')::date and not is_admin() then raise exception 'This can only be signed on its own day'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Please give the name'; end if;
  if coalesce(p_signature, '') not like 'data:image/png;base64,%' or length(p_signature) > 500000 then raise exception 'Please sign in the box'; end if;
  if (select count(*) from risk_signatures where record_id = r.id) >= 40 then raise exception 'That''s as many signatures as one can hold'; end if;
  if exists (select 1 from risk_signatures where record_id = r.id and lower(name) = lower(btrim(p_name))) then raise exception '% has already signed this', btrim(p_name); end if;
  insert into risk_signatures (org_id, record_id, name, signature, added_by)
    values (r.org_id, r.id, left(btrim(p_name), 120), p_signature, (select name from staff where id = current_staff_id()));
end $$;

revoke all on function risk_save(uuid, text, text, text, uuid, jsonb, jsonb, text, text, date), risk_sign(uuid, text, text) from public, anon;
grant execute on function risk_save(uuid, text, text, text, uuid, jsonb, jsonb, text, text, date), risk_sign(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
