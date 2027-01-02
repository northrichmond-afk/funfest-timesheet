-- Fun Fest Hub — migration 106: risk assessments filled in and signed on the day
-- Run once in Supabase (after 105): SQL Editor → New query → paste → Run. Safe to run again.
--  • risk_records: one row each time a club fills in an activity's risk assessment, for that day only: which form (the
--    version it was), the checks, any other risks found today, and who did it. Never changed or deleted, only marked
--    as a mistake (with the reason).
--  • risk_signatures: everyone who signed it; the first is the person who filled it in, others can be added that day.
--  • Written only by the functions below. Admins read them (Dashboard › Risk assessments). Staff on shift whose role has
--    the 'safety' tick fill them in on the staff app's Today (staff_risk), and can open the forms' files while on shift.

create table if not exists risk_records (
  id uuid primary key,                     -- made by the browser, so a second tap can't save it twice
  org_id uuid not null references orgs(id),
  club text not null,
  day date not null,
  activity text not null,
  activity_key text not null,              -- activityKey() in shared/risk.js; 'site' for a form shown every day
  form_id uuid references risk_forms(id),  -- null: no form yet, the risks were written down on the day
  form_title text,
  checks jsonb not null,                   -- [{ q, a: 'yes' | 'no' | 'na', note }]
  risks jsonb not null default '[]',       -- [{ risk, level: 'L' | 'M' | 'H', action }]
  notes text,
  problems int not null default 0,
  staff_id uuid references staff(id) on delete set null,
  staff_name text not null,
  done_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by text,
  void_reason text
);
create index if not exists risk_records_club_day on risk_records (org_id, club, day desc);
create table if not exists risk_signatures (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  record_id uuid not null references risk_records(id) on delete cascade,
  name text not null,
  signature text not null,
  signed_at timestamptz not null default now(),
  added_by text                            -- whose login it was signed on
);
create index if not exists risk_signatures_record on risk_signatures (record_id);
alter table risk_records enable row level security;
alter table risk_signatures enable row level security;

do $$
declare t text;
begin
  foreach t in array array['risk_records', 'risk_signatures'] loop
    execute format('drop policy if exists %I on %I', t || '_read', t);
    execute format('create policy %I on %I for select to authenticated using ((select is_admin()))', t || '_read', t);
    execute format('drop policy if exists %I on %I', t || '_org', t);
    execute format('create policy %I on %I as restrictive for all to authenticated using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()))', t || '_org', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;

-- Deleting a club deletes its filled-in assessments too
create or replace function club_risk_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from risk_records where org_id = old.org_id and club = old.slug;
  return null;
end $$;
revoke all on function club_risk_delete() from public, anon, authenticated;
drop trigger if exists club_risk_delete on clubs;
create trigger club_risk_delete after delete on clubs for each row execute function club_risk_delete();

-- Fill in and sign one, for today (London). Who may: safety_club_ok (migration 104)
create or replace function risk_save(p_id uuid, p_club text, p_activity text, p_key text, p_form uuid, p_checks jsonb, p_risks jsonb, p_notes text, p_signature text) returns void
language plpgsql security definer set search_path = public as $$
declare x jsonb; list jsonb := '[]'; rs jsonb := '[]'; bad int := 0; me staff; f risk_forms;
begin
  if not safety_club_ok(p_club) then raise exception 'You can fill in a club''s risk assessments only while you''re on shift there, if your role has Safety checks'; end if;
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
    values (p_id, current_org_id(), p_club, (now() at time zone 'Europe/London')::date, left(btrim(p_activity), 150), left(btrim(p_key), 150), f.id, f.title, list, rs,
      nullif(left(btrim(coalesce(p_notes, '')), 2000), ''), bad, me.id, me.name)
    on conflict (id) do nothing;
  if found then
    insert into risk_signatures (org_id, record_id, name, signature, added_by) values (current_org_id(), p_id, me.name, p_signature, me.name);
  end if;
end $$;

-- Somebody else running the activity signs the same one, the same day
create or replace function risk_sign(p_id uuid, p_name text, p_signature text) returns void
language plpgsql security definer set search_path = public as $$
declare r risk_records;
begin
  select * into r from risk_records where id = p_id and org_id = current_org_id() for update;
  if r.id is null or not safety_club_ok(r.club) then raise exception 'You can sign a club''s risk assessments only while you''re on shift there, if your role has Safety checks'; end if;
  if r.voided_at is not null or r.day <> (now() at time zone 'Europe/London')::date then raise exception 'This can only be signed on its own day'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Please give the name'; end if;
  if coalesce(p_signature, '') not like 'data:image/png;base64,%' or length(p_signature) > 500000 then raise exception 'Please sign in the box'; end if;
  if (select count(*) from risk_signatures where record_id = r.id) >= 40 then raise exception 'That''s as many signatures as one can hold'; end if;
  if exists (select 1 from risk_signatures where record_id = r.id and lower(name) = lower(btrim(p_name))) then raise exception '% has already signed this', btrim(p_name); end if;
  insert into risk_signatures (org_id, record_id, name, signature, added_by)
    values (r.org_id, r.id, left(btrim(p_name), 120), p_signature, (select name from staff where id = current_staff_id()));
end $$;

-- Admins: one saved by mistake stays on record, marked with who said so and why, and no longer counts
create or replace function risk_void(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Please give a reason'; end if;
  update risk_records set voided_at = now(), voided_by = (select name from staff where id = current_staff_id()), void_reason = left(btrim(p_reason), 500)
    where id = p_id and org_id = current_org_id() and voided_at is null;
  if not found then raise exception 'This one isn''t there any more, or is already marked as a mistake'; end if;
end $$;

-- Staff app › Today: for each club this person is on shift at, today's activities (no children's details), the forms,
-- and what's been filled in today
create or replace function staff_risk() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('club', c.slug, 'label', coalesce(nullif(c.label, ''), c.name, c.slug),
      'lines', (select coalesce(jsonb_agg(distinct jsonb_build_object('activity', btrim(bl.activity), 'slot', bl.slot)), '[]'::jsonb) from booking_lines bl
        join recon_orders ro on ro.org_id = bl.org_id and ro.site = bl.site and ro.order_id = bl.order_id
        where bl.org_id = c.org_id and bl.site = c.slug and bl.day = (now() at time zone 'Europe/London')::date and not bl.refunded and btrim(coalesce(bl.activity, '')) <> ''
          and coalesce(ro.status, '') not in ('cancelled', 'refunded', 'failed', 'trash', 'pending')),
      'forms', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'title', f.title, 'activities', f.activities, 'clubs', f.clubs, 'every_day', f.every_day, 'path', f.path, 'file_name', f.file_name) order by f.title), '[]'::jsonb)
        from risk_forms f where f.org_id = c.org_id and f.archived_at is null),
      'records', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'activity_key', r.activity_key, 'form_id', r.form_id, 'staff_name', r.staff_name, 'done_at', r.done_at,
          'signers', (select jsonb_agg(s.name order by s.signed_at) from risk_signatures s where s.record_id = r.id))), '[]'::jsonb)
        from risk_records r where r.org_id = c.org_id and r.club = c.slug and r.day = (now() at time zone 'Europe/London')::date and r.voided_at is null)) order by c.sort, c.name), '[]'::jsonb)
  from clubs c
  where c.org_id = current_org_id() and safety_club_ok(c.slug)
    and exists (select 1 from time_entries e join sites v on v.id = e.site_id
      where e.staff_id = current_staff_id() and e.actual_end is null and e.org_id = c.org_id and v.club_slug = c.slug)
$$;

-- May this person open the forms' files? Admins; others while on shift, with the 'safety' tick
create or replace function risk_files_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or exists (select 1 from unnest(my_onshift_club_slugs()) s where safety_club_ok(s))
$$;
drop policy if exists risk_forms_file_read on storage.objects;
create policy risk_forms_file_read on storage.objects for select
  using (bucket_id = 'risk-forms' and (storage.foldername(objects.name))[1] = current_org_id()::text and risk_files_ok());

revoke all on function risk_save(uuid, text, text, text, uuid, jsonb, jsonb, text, text), risk_sign(uuid, text, text), risk_void(uuid, text), staff_risk(), risk_files_ok() from public, anon;
grant execute on function risk_save(uuid, text, text, text, uuid, jsonb, jsonb, text, text), risk_sign(uuid, text, text), risk_void(uuid, text), staff_risk(), risk_files_ok() to authenticated;

notify pgrst, 'reload schema';
