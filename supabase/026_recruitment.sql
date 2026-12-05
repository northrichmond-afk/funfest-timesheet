-- Fun Fest Timesheet — migration 026: online application form and reference requests
-- Run once in Supabase (after 025): SQL Editor → New query → paste → Run. Safe to run again.
--
-- Pending staff (applicants) can sign in, but reach only their own application, through the
-- applicant_* functions below: they are not staff yet (current_staff_id() stays null for them).
-- Referees have no login: each reference request has a long random link (token) and the
-- reference_* functions accept only that.
create extension if not exists pgcrypto with schema extensions;

-- Applicants may create a login (password sign-up or Google) so they can fill in the form
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare em text := lower(coalesce(event -> 'user' ->> 'email', ''));
begin
  if em <> '' and exists (select 1 from staff where lower(email) = em and status in ('pending', 'invited', 'active')) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'This email is not on the Fun Fest staff list. Ask your manager to add it.'));
end $$;

-- ── Tables ────────────────────────────────────────────────────
create table if not exists job_applications (
  staff_id uuid primary key references staff(id) on delete cascade,
  org_id uuid not null references orgs(id),
  data jsonb not null default '{}'::jsonb,
  signature text,
  submitted_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table job_applications enable row level security;
drop policy if exists job_applications_admin on job_applications;
create policy job_applications_admin on job_applications for all to authenticated
  using ((select is_admin())) with check ((select is_admin()));
drop policy if exists job_applications_org on job_applications;
create policy job_applications_org on job_applications as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));

create table if not exists reference_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  staff_id uuid not null references staff(id) on delete cascade,
  referee jsonb not null default '{}'::jsonb,        -- name, job, organisation, address, phone, email, relationship
  token text not null unique default encode(gen_random_bytes(24), 'hex'),
  sent_at timestamptz,
  opened_at timestamptz,
  submitted_at timestamptz,
  answers jsonb,
  signature text,
  created_at timestamptz not null default now()
);
create index if not exists reference_requests_staff on reference_requests (staff_id);
alter table reference_requests enable row level security;
drop policy if exists reference_requests_admin on reference_requests;
create policy reference_requests_admin on reference_requests for all to authenticated
  using ((select is_admin())) with check ((select is_admin()));
drop policy if exists reference_requests_org on reference_requests;
create policy reference_requests_org on reference_requests as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));

-- ── Applicants (Pending staff, signed in) ─────────────────────
create or replace function current_applicant_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from staff
  where status = 'pending'
    and (auth_user_id = auth.uid() or (auth_user_id is null and lower(email) = lower(auth.jwt() ->> 'email')))
  order by (auth_user_id is not distinct from auth.uid()) desc
  limit 1
$$;

create or replace function applicant_me() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s staff; a job_applications; b text;
begin
  select * into s from staff where id = current_applicant_id();
  if s.id is null then return null; end if;
  select * into a from job_applications where staff_id = s.id;
  select brand into b from orgs where id = s.org_id;
  return jsonb_build_object('id', s.id, 'name', s.name, 'email', s.email, 'phone', s.phone, 'brand', coalesce(b, 'Fun Fest'),
    'data', coalesce(a.data, '{}'::jsonb), 'submitted_at', a.submitted_at, 'updated_at', a.updated_at);
end $$;

create or replace function applicant_save(p_data jsonb, p_signature text default null, p_submit boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s staff; a job_applications; r jsonb; i int := 0;
begin
  select * into s from staff where id = current_applicant_id();
  if s.id is null then raise exception 'Only applicants can do this'; end if;
  if length(p_data::text) > 60000 or length(coalesce(p_signature, '')) > 400000 then raise exception 'The form is too large'; end if;
  select * into a from job_applications where staff_id = s.id;
  if a.submitted_at is not null then raise exception 'Your application has already been sent'; end if;
  if p_submit and (p_signature is null or p_signature not like 'data:image/png;base64,%') then raise exception 'Please sign the form'; end if;
  insert into job_applications (staff_id, org_id, data, signature, submitted_at, updated_at)
  values (s.id, s.org_id, p_data, case when p_submit then p_signature end, case when p_submit then now() end, now())
  on conflict (staff_id) do update set data = excluded.data, signature = excluded.signature, submitted_at = excluded.submitted_at, updated_at = now();
  -- On submit, list the referees given on the form, ready for the admin to send requests
  if p_submit then
    for r in select value from jsonb_array_elements(coalesce(p_data -> 'referees', '[]'::jsonb)) loop
      i := i + 1;
      if coalesce(trim(r ->> 'name'), '') <> '' and not exists (
        select 1 from reference_requests where staff_id = s.id and lower(referee ->> 'email') = lower(coalesce(r ->> 'email', '')) and coalesce(r ->> 'email', '') <> '') then
        insert into reference_requests (org_id, staff_id, referee) values (s.org_id, s.id, r);
      end if;
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'submitted', p_submit);
end $$;

revoke all on function current_applicant_id() from public, anon;
revoke all on function applicant_me() from public, anon;
revoke all on function applicant_save(jsonb, text, boolean) from public, anon;
grant execute on function applicant_me() to authenticated;
grant execute on function applicant_save(jsonb, text, boolean) to authenticated;

-- ── Referees (no login: the link's token only) ────────────────
create or replace function reference_get(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q reference_requests; s staff; b text; post text;
begin
  if p_token is null or length(p_token) < 40 then return null; end if;
  select * into q from reference_requests where token = p_token;
  if q.id is null then return null; end if;
  select * into s from staff where id = q.staff_id;
  select brand into b from orgs where id = q.org_id;
  select data ->> 'job_title' into post from job_applications where staff_id = q.staff_id;
  if q.submitted_at is not null then
    return jsonb_build_object('submitted', true, 'brand', coalesce(b, 'Fun Fest'), 'applicant', s.name);
  end if;
  update reference_requests set opened_at = coalesce(opened_at, now()) where id = q.id;
  return jsonb_build_object('submitted', false, 'brand', coalesce(b, 'Fun Fest'), 'applicant', s.name, 'post', post,
    'referee', q.referee ->> 'name', 'organisation', q.referee ->> 'organisation');
end $$;

create or replace function reference_submit(p_token text, p_answers jsonb, p_signature text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q reference_requests;
begin
  if p_token is null or length(p_token) < 40 then raise exception 'This link is not valid'; end if;
  select * into q from reference_requests where token = p_token for update;
  if q.id is null then raise exception 'This link is not valid'; end if;
  if q.submitted_at is not null then raise exception 'This reference has already been sent. Thank you.'; end if;
  if length(p_answers::text) > 40000 or length(coalesce(p_signature, '')) > 400000 then raise exception 'The form is too large'; end if;
  if p_signature is null or p_signature not like 'data:image/png;base64,%' then raise exception 'Please sign the form'; end if;
  update reference_requests set answers = p_answers, signature = p_signature, submitted_at = now() where id = q.id;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function reference_get(text) from public;
revoke all on function reference_submit(text, jsonb, text) from public;
grant execute on function reference_get(text) to anon, authenticated;
grant execute on function reference_submit(text, jsonb, text) to anon, authenticated;
