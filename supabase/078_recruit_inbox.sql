-- 078: recruitment emails loaded automatically (Setup › Recruitment › Automatic recruitment emails).
-- A Google Apps Script in the club's Google account (made on that card, shared/recruitscript.js) runs every 15 minutes:
--  • replies to "Reference request: <name>" (typed in, or a PDF / Word file attached) → the referee's request is marked
--    received (answers.by_email, the email text kept) and the files go to the person's files (kind Reference);
--  • new answers to the club's Google Form "Application for Employment…", "Fun Fest Recruitment" emails from the
--    website, and emails with a CV attached → a new person on Employees › Pending (or the files added to the person
--    with that email), the answers / CV kept in their files (kind Application / CV).
-- The script can't write to file storage, so files wait in recruit_files (base64) until an admin page moves them
-- into staff-docs (moveRecruitFiles in admin/recruitinbox.js). Every email / form answer is used once (recruit_inbox).

create table if not exists recruit_keys (
  org_id uuid primary key default current_org_id() references orgs(id),
  key_hash text not null,
  created_at timestamptz not null default now(),
  last_run timestamptz,
  last_result text
);
alter table recruit_keys enable row level security;
drop policy if exists recruit_keys_admin on recruit_keys;
create policy recruit_keys_admin on recruit_keys for select to authenticated using (org_id = (select current_org_id()) and (select is_admin()));

create table if not exists recruit_inbox (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  msg_id text not null,
  kind text not null,                 -- 'reference' | 'application'
  source text,                        -- 'email', 'google form', 'website', 'cv'
  outcome text not null,              -- 'reference received', 'new applicant', 'added to existing', 'not matched'
  staff_id uuid references staff(id) on delete set null,
  request_id uuid references reference_requests(id) on delete set null,
  from_email text,
  subject text,
  received_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, msg_id)
);
alter table recruit_inbox enable row level security;
drop policy if exists recruit_inbox_admin on recruit_inbox;
create policy recruit_inbox_admin on recruit_inbox for all to authenticated using ((select is_admin())) with check ((select is_admin()));
drop policy if exists recruit_inbox_org on recruit_inbox;
create policy recruit_inbox_org on recruit_inbox as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));

create table if not exists recruit_files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  staff_id uuid not null references staff(id) on delete cascade,
  request_id uuid references reference_requests(id) on delete set null,
  kind text not null,                 -- 'Reference' | 'Application' | 'CV'
  file_name text not null,
  mime_type text,
  data_b64 text not null,
  created_at timestamptz not null default now()
);
alter table recruit_files enable row level security;
drop policy if exists recruit_files_admin on recruit_files;
create policy recruit_files_admin on recruit_files for all to authenticated using ((select is_admin())) with check ((select is_admin()));
drop policy if exists recruit_files_org on recruit_files;
create policy recruit_files_org on recruit_files as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));

-- Admin: a new key for the script (shown once; the old one stops working)
create or replace function recruit_new_key() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare k text := encode(gen_random_bytes(24), 'hex');
begin
  if not is_admin() then raise exception 'Only admins can do this'; end if;
  insert into recruit_keys (org_id, key_hash) values (current_org_id(), encode(digest(k, 'sha256'), 'hex'))
  on conflict (org_id) do update set key_hash = excluded.key_hash, created_at = now();
  return k;
end $$;
revoke all on function recruit_new_key() from public, anon;
grant execute on function recruit_new_key() to authenticated;

create or replace function recruit_key_org(p_key text) returns uuid
language sql security definer stable set search_path = public, extensions as $$
  select org_id from recruit_keys where p_key is not null and length(p_key) >= 32
    and key_hash = encode(digest(p_key, 'sha256'), 'hex') limit 1;
$$;
revoke all on function recruit_key_org(text) from public, anon, authenticated;

-- keep the files the script sent (at most 10 files of 8 MB each per email)
create or replace function recruit_keep_files(p_org uuid, p_staff uuid, p_request uuid, p_kind text, p_files jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare f jsonb; n int := 0;
begin
  for f in select * from jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) limit 10 loop
    if coalesce(f->>'b64', '') = '' or length(f->>'b64') > 11000000 then continue; end if;
    insert into recruit_files (org_id, staff_id, request_id, kind, file_name, mime_type, data_b64)
    values (p_org, p_staff, p_request, coalesce(nullif(f->>'kind', ''), p_kind), left(coalesce(nullif(f->>'name', ''), 'file'), 120), f->>'type', f->>'b64');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function recruit_keep_files(uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;

-- The script: what to look for (open reference requests and the message ids already used)
create or replace function recruit_config(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := recruit_key_org(p_key);
begin
  if o is null then raise exception 'Unknown key'; end if;
  return jsonb_build_object(
    'brand', (select brand from orgs where id = o),
    'open_refs', (select count(*) from reference_requests r where r.org_id = o and r.submitted_at is null and r.sent_at > now() - interval '120 days'),
    'seen', coalesce((select jsonb_agg(msg_id) from (select msg_id from recruit_inbox where org_id = o order by created_at desc limit 3000) x), '[]'::jsonb));
end $$;

-- A reply to "Reference request: <name>": find the open request (the referee's email first, then the person named in the
-- subject and the referee's name in the email), mark it received and keep the text and the files.
create or replace function recruit_reference(p_key text, p_msg_id text, p_from text, p_subject text, p_text text,
  p_received_at timestamptz default now(), p_files jsonb default '[]') returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := recruit_key_org(p_key); r reference_requests; s staff; fr text := lower(trim(coalesce(p_from, '')));
  who text := trim(regexp_replace(coalesce(p_subject, ''), '^\s*((re|fwd?|aw)\s*:\s*)*reference request\s*:\s*', '', 'i'));
  body text := lower(coalesce(p_text, '')); n int; out text;
begin
  if o is null then raise exception 'Unknown key'; end if;
  if exists (select 1 from recruit_inbox where org_id = o and msg_id = p_msg_id) then return jsonb_build_object('outcome', 'already done'); end if;
  -- 1. an open request sent to this address
  select rr.* into r from reference_requests rr join staff st on st.id = rr.staff_id
    where rr.org_id = o and rr.submitted_at is null and lower(trim(rr.referee->>'email')) = fr
    order by (lower(st.name) = lower(who)) desc, rr.sent_at desc nulls last limit 1;
  -- 2. the person named in the subject: the open request whose referee's first or last name is in the email
  if r.id is null and who <> '' then
    select rr.* into r from reference_requests rr join staff st on st.id = rr.staff_id
      where rr.org_id = o and rr.submitted_at is null and lower(regexp_replace(st.name, '\s+', ' ', 'g')) = lower(regexp_replace(who, '\s+', ' ', 'g'))
        and exists (select 1 from regexp_split_to_table(lower(coalesce(rr.referee->>'name', '')), '\s+') w where length(w) > 2 and position(w in body) > 0)
      order by rr.sent_at desc nulls last limit 1;
  end if;
  if r.id is null then
    insert into recruit_inbox (org_id, msg_id, kind, source, outcome, from_email, subject, received_at)
    values (o, p_msg_id, 'reference', 'email', 'not matched', fr, left(p_subject, 300), p_received_at);
    return jsonb_build_object('outcome', 'not matched');
  end if;
  select * into s from staff where id = r.staff_id;
  update reference_requests set submitted_at = coalesce(p_received_at, now()),
    answers = jsonb_build_object('by_email', true, 'auto', true, 'from', fr, 'subject', left(p_subject, 300), 'email_text', left(coalesce(p_text, ''), 20000))
    where id = r.id;
  n := recruit_keep_files(o, s.id, r.id, 'Reference', p_files);
  insert into recruit_inbox (org_id, msg_id, kind, source, outcome, staff_id, request_id, from_email, subject, received_at)
  values (o, p_msg_id, 'reference', 'email', 'reference received', s.id, r.id, fr, left(p_subject, 300), p_received_at);
  return jsonb_build_object('outcome', 'reference received', 'staff', s.name, 'files', n);
end $$;

-- An application (Google Form answer, website form, CV email): a new Pending person, or the person with that email
create or replace function recruit_application(p_key text, p_msg_id text, p_source text, p_name text, p_email text, p_phone text,
  p_subject text default null, p_received_at timestamptz default now(), p_files jsonb default '[]') returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := recruit_key_org(p_key); s staff; em text := lower(trim(coalesce(p_email, '')));
  nm text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); outc text; n int;
begin
  if o is null then raise exception 'Unknown key'; end if;
  if exists (select 1 from recruit_inbox where org_id = o and msg_id = p_msg_id) then return jsonb_build_object('outcome', 'already done'); end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    insert into recruit_inbox (org_id, msg_id, kind, source, outcome, from_email, subject, received_at)
    values (o, p_msg_id, 'application', p_source, 'not matched', em, left(p_subject, 300), p_received_at);
    return jsonb_build_object('outcome', 'no email address');
  end if;
  select * into s from staff where org_id = o and lower(email) = em order by created_at limit 1;
  if s.id is null then
    insert into staff (org_id, name, email, phone, status)
    values (o, coalesce(nullif(nm, ''), split_part(em, '@', 1)), em, nullif(trim(coalesce(p_phone, '')), ''), 'pending')
    returning * into s;
    outc := 'new applicant';
  else
    outc := 'added to existing';
    if s.phone is null and nullif(trim(coalesce(p_phone, '')), '') is not null then update staff set phone = trim(p_phone) where id = s.id; end if;
  end if;
  n := recruit_keep_files(o, s.id, null, 'Application', p_files);
  insert into recruit_inbox (org_id, msg_id, kind, source, outcome, staff_id, from_email, subject, received_at)
  values (o, p_msg_id, 'application', p_source, outc, s.id, em, left(p_subject, 300), p_received_at);
  return jsonb_build_object('outcome', outc, 'staff', s.name, 'files', n);
end $$;

create or replace function recruit_done(p_key text, p_result text) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := recruit_key_org(p_key);
begin
  if o is null then raise exception 'Unknown key'; end if;
  update recruit_keys set last_run = now(), last_result = left(p_result, 500) where org_id = o;
end $$;

revoke all on function recruit_config(text) from public;
revoke all on function recruit_reference(text, text, text, text, text, timestamptz, jsonb) from public;
revoke all on function recruit_application(text, text, text, text, text, text, text, timestamptz, jsonb) from public;
revoke all on function recruit_done(text, text) from public;
grant execute on function recruit_config(text) to anon, authenticated;
grant execute on function recruit_reference(text, text, text, text, text, timestamptz, jsonb) to anon, authenticated;
grant execute on function recruit_application(text, text, text, text, text, text, text, timestamptz, jsonb) to anon, authenticated;
grant execute on function recruit_done(text, text) to anon, authenticated;
