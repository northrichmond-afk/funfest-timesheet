-- Fun Fest Timesheet — migration 019: franchisees (organisations) with their data kept apart
-- Run once in Supabase (after 018): SQL Editor → New query → paste → Run. Safe to run again.
--
-- Every row now belongs to a franchisee (org_id). A restrictive row-level security policy on every
-- table means people only ever see and change their own franchisee's rows, on top of the existing
-- rules (staff see their own, admins see everything — now: everything of their franchisee).
-- Existing data goes to "Vadivu Fun Fest Club Ltd". Nothing changes for its users.

create table if not exists orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,                    -- business, e.g. Vadivu Fun Fest Club Ltd
  brand text not null default 'Fun Fest',-- name used in emails / invites / file names
  details jsonb not null default '{}',   -- company number, phone, address …
  active boolean not null default true,
  created_at timestamptz not null default now()
);
insert into orgs (id, name, brand, details)
values ('00000000-0000-0000-0000-00000000f001', 'Vadivu Fun Fest Club Ltd', 'Fun Fest', '{"companyNo":"12924442","phone":"07545 331344"}')
on conflict (id) do nothing;

-- Platform owners: can set up franchisees (no access to their data from this)
create table if not exists platform_owners (
  email text primary key,
  created_at timestamptz not null default now()
);
insert into platform_owners (email) values ('northrichmond@funfestholidayclub.co.uk') on conflict do nothing;

-- the franchisee of the signed-in person (from their staff record)
create or replace function current_org_id() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  return (select org_id from staff where id = current_staff_id());
end $$;
create or replace function is_platform_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_owners where lower(email) = lower(coalesce(auth.jwt()->>'email', '')))
$$;

alter table orgs enable row level security;
drop policy if exists orgs_read on orgs;
create policy orgs_read on orgs for select using (id = (select current_org_id()) or (select is_platform_owner()));
drop policy if exists orgs_owner on orgs;
create policy orgs_owner on orgs for all using ((select is_platform_owner())) with check ((select is_platform_owner()));
drop policy if exists orgs_admin_update on orgs;
create policy orgs_admin_update on orgs for update using (id = (select current_org_id()) and (select is_admin())) with check (id = (select current_org_id()));
alter table platform_owners enable row level security;
drop policy if exists platform_owners_read on platform_owners;
create policy platform_owners_read on platform_owners for select using ((select is_platform_owner()));

-- org_id on every table, existing rows → Vadivu, then: required, defaults to the signed-in person's franchisee,
-- and a restrictive policy keeps each franchisee to its own rows
do $$ declare t text; begin
  foreach t in array array['sites','staff','planned_shifts','time_entries','adjustments','correction_requests','locked_periods','settings',
                           'staff_profiles','staff_documents','accident_reports','attendance','suitability_declarations','dbs_status_checks',
                           'recon_settings','recon_secrets','recon_orders','pp_payments','pp_payouts','bank_tx','recon_overrides','booking_lines','clubs'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('alter table %I add column if not exists org_id uuid references orgs(id)', t);
    execute format('update %I set org_id = %L where org_id is null', t, '00000000-0000-0000-0000-00000000f001');
    execute format('alter table %I alter column org_id set default current_org_id()', t);
    execute format('alter table %I alter column org_id set not null', t);
    execute format('create index if not exists %I on %I (org_id)', t || '_org_idx', t);
    execute format('drop policy if exists %I on %I', t || '_org', t);
    execute format('create policy %I on %I as restrictive for all to authenticated using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()))', t || '_org', t);
  end loop;
end $$;

-- one settings row per franchisee (was a single row with id 1; the app still asks for id 1 and gets its own)
do $$ declare t text; c text; begin
  foreach t in array array['settings','recon_settings','recon_secrets'] loop
    select conname into c from pg_constraint where conrelid = ('public.' || t)::regclass and contype = 'p';
    if c is not null and c <> t || '_org_pkey' then
      execute format('alter table %I drop constraint %I', t, c);
      execute format('alter table %I add constraint %I primary key (org_id)', t, t || '_org_pkey');
    end if;
  end loop;
end $$;

-- keys that were unique across everything are now unique per franchisee
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.bank_tx'::regclass and contype = 'p';
  if c <> 'bank_tx_org_pkey' then
    execute format('alter table bank_tx drop constraint %I', c);
    alter table bank_tx add constraint bank_tx_org_pkey primary key (org_id, id);
  end if;
  select conname into c from pg_constraint where conrelid = 'public.recon_overrides'::regclass and contype = 'p';
  if c <> 'recon_overrides_org_pkey' then
    execute format('alter table recon_overrides drop constraint %I', c);
    alter table recon_overrides add constraint recon_overrides_org_pkey primary key (org_id, site, order_id);
  end if;
end $$;

-- staff files: an admin only sees files of their own franchisee's staff
drop policy if exists staff_docs_read on storage.objects;
create policy staff_docs_read on storage.objects for select
  using (bucket_id = 'staff-docs' and ((storage.foldername(name))[1] = current_staff_id()::text
    or (is_admin() and exists (select 1 from staff s where s.id::text = (storage.foldername(name))[1] and s.org_id = current_org_id()))));
drop policy if exists staff_docs_insert on storage.objects;
create policy staff_docs_insert on storage.objects for insert
  with check (bucket_id = 'staff-docs' and ((storage.foldername(name))[1] = current_staff_id()::text
    or (is_admin() and exists (select 1 from staff s where s.id::text = (storage.foldername(name))[1] and s.org_id = current_org_id()))));
drop policy if exists staff_docs_delete on storage.objects;
create policy staff_docs_delete on storage.objects for delete
  using (bucket_id = 'staff-docs' and (
    (is_admin() and exists (select 1 from staff s where s.id::text = (storage.foldername(name))[1] and s.org_id = current_org_id()))
    or ((storage.foldername(name))[1] = current_staff_id()::text
        and exists (select 1 from staff_documents d where d.storage_path = name and d.synced_at is null))));

-- functions that work across rows: limited to the caller's franchisee
CREATE OR REPLACE FUNCTION public.clock_in(p_lat double precision, p_lng double precision, p_accuracy double precision, p_client_time timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  me uuid := current_staff_id();
  st sites; d double precision; t timestamptz := now();
  tz text := (select timezone from settings where id = 1 and org_id = current_org_id());
  ps uuid; e time_entries; flag text;
begin
  if me is null then return json_build_object('ok', false, 'error', 'not_registered'); end if;
  if (select consent_location_at from staff where id = me) is null then
    return json_build_object('ok', false, 'error', 'no_consent'); end if;
  if exists (select 1 from time_entries where staff_id = me and actual_end is null) then
    return json_build_object('ok', false, 'error', 'already_on_shift'); end if;

  if p_client_time is not null and p_client_time < now() and p_client_time > now() - interval '12 hours' then
    t := p_client_time;
    if now() - t > interval '5 minutes' then flag := 'Submitted offline'; end if;
  end if;

  select s.* into st
    from sites s where s.active and s.org_id = current_org_id() order by distance_m(p_lat, p_lng, s.lat, s.lng) limit 1;
  if st.id is null then return json_build_object('ok', false, 'error', 'no_sites'); end if;
  d := distance_m(p_lat, p_lng, st.lat, st.lng);
  if d > st.geofence_radius_m then
    return json_build_object('ok', false, 'error', 'outside_geofence',
                             'site', st.name, 'distance_m', round(d));
  end if;

  select id into ps from planned_shifts
   where staff_id = me and shift_date = (t at time zone tz)::date;

  insert into time_entries (staff_id, site_id, planned_shift_id, actual_start,
                            start_lat, start_lng, start_accuracy, start_distance_m,
                            source, status, flag_reason)
  values (me, st.id, ps, t, p_lat, p_lng, p_accuracy, d, 'app',
          case when flag is null then 'open' else 'flagged' end, flag)
  returning * into e;
  return json_build_object('ok', true, 'entry', row_to_json(e), 'site', st.name);
end $function$;

CREATE OR REPLACE FUNCTION public.clock_out(p_lat double precision, p_lng double precision, p_accuracy double precision, p_client_time timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  me uuid := current_staff_id();
  e time_entries; st sites; d double precision; t timestamptz := now(); flags text[] := '{}';
begin
  if me is null then return json_build_object('ok', false, 'error', 'not_registered'); end if;
  select * into e from time_entries where staff_id = me and actual_end is null;
  if e.id is null then return json_build_object('ok', false, 'error', 'not_on_shift'); end if;

  if p_client_time is not null and p_client_time < now() and p_client_time > e.actual_start then
    t := p_client_time;
    if now() - t > interval '5 minutes' then flags := flags || 'Submitted offline'; end if;
  end if;

  select * into st from sites where id = e.site_id;
  if st.id is not null and p_lat is not null then
    d := distance_m(p_lat, p_lng, st.lat, st.lng);
    if d > st.geofence_radius_m then
      flags := flags || format('Ended %s m from site', round(d));
    end if;
  else
    flags := flags || 'No location at end';
  end if;
  if e.flag_reason is not null then flags := e.flag_reason || flags; end if;

  update time_entries set actual_end = t, end_lat = p_lat, end_lng = p_lng,
         end_accuracy = p_accuracy, end_distance_m = d,
         status = case when array_length(flags, 1) > 0 then 'flagged' else 'closed' end,
         flag_reason = nullif(array_to_string(flags, '; '), '')
   where id = e.id returning * into e;
  return json_build_object('ok', true, 'entry', row_to_json(e));
end $function$;

CREATE OR REPLACE FUNCTION public.admin_update_entry(p_entry uuid, p_start timestamp with time zone, p_end timestamp with time zone, p_reason text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e time_entries; me uuid := current_staff_id();
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  select * into e from time_entries where id = p_entry and org_id = current_org_id();
  if e.id is null then raise exception 'Entry not found'; end if;
  if is_locked(e.actual_start) or is_locked(p_start) then raise exception 'This pay period is locked'; end if;
  if p_end is not null and p_end <= p_start then raise exception 'End must be after start'; end if;

  if e.actual_start is distinct from p_start then
    insert into adjustments (time_entry_id, field_changed, old_value, new_value, reason, changed_by)
    values (e.id, 'actual_start', e.actual_start::text, p_start::text, p_reason, me);
  end if;
  if e.actual_end is distinct from p_end then
    insert into adjustments (time_entry_id, field_changed, old_value, new_value, reason, changed_by)
    values (e.id, 'actual_end', e.actual_end::text, p_end::text, p_reason, me);
  end if;
  update time_entries set actual_start = p_start, actual_end = p_end,
         status = case when p_end is null then 'open' else 'approved' end
   where id = e.id returning * into e;
  return row_to_json(e);
end $function$;

CREATE OR REPLACE FUNCTION public.admin_add_entry(p_staff uuid, p_site uuid, p_start timestamp with time zone, p_end timestamp with time zone, p_reason text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e time_entries; tz text := (select timezone from settings where id = 1 and org_id = current_org_id());
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  if not exists (select 1 from staff where id = p_staff and org_id = current_org_id())
     or (p_site is not null and not exists (select 1 from sites where id = p_site and org_id = current_org_id())) then
    raise exception 'Staff member or venue not found'; end if;
  if is_locked(p_start) then raise exception 'This pay period is locked'; end if;
  if p_end <= p_start then raise exception 'End must be after start'; end if;
  insert into time_entries (staff_id, site_id, planned_shift_id, actual_start, actual_end, source, status, flag_reason)
  values (p_staff, p_site,
          (select id from planned_shifts where staff_id = p_staff and shift_date = (p_start at time zone tz)::date),
          p_start, p_end, 'admin', 'approved', 'Manual entry')
  returning * into e;
  insert into adjustments (time_entry_id, field_changed, old_value, new_value, reason, changed_by)
  values (e.id, 'created', null, p_start::text || ' → ' || p_end::text, p_reason, current_staff_id());
  return row_to_json(e);
end $function$;

CREATE OR REPLACE FUNCTION public.admin_set_status(p_entry uuid, p_status text, p_reason text DEFAULT 'Reviewed'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e time_entries;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into e from time_entries where id = p_entry and org_id = current_org_id();
  if e.id is null then raise exception 'Entry not found'; end if;
  if is_locked(e.actual_start) then raise exception 'This pay period is locked'; end if;
  if e.actual_end is null and p_status <> 'open' then raise exception 'Shift has not ended'; end if;
  insert into adjustments (time_entry_id, field_changed, old_value, new_value, reason, changed_by)
  values (e.id, 'status', e.status, p_status, p_reason, current_staff_id());
  update time_entries set status = p_status where id = p_entry;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_resolve_request(p_request uuid, p_approve boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r correction_requests; e time_entries;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into r from correction_requests where id = p_request and status = 'pending' and org_id = current_org_id();
  if r.id is null then raise exception 'Request not found'; end if;
  if p_approve then
    select * into e from time_entries where id = r.time_entry_id;
    perform admin_update_entry(e.id, coalesce(r.requested_start, e.actual_start),
                               coalesce(r.requested_end, e.actual_end), 'Staff request: ' || r.note);
  end if;
  update correction_requests set status = case when p_approve then 'approved' else 'rejected' end,
         resolved_by = current_staff_id(), resolved_at = now() where id = r.id;
end $function$;

CREATE OR REPLACE FUNCTION public.is_locked(ts timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from locked_periods
    where org_id = current_org_id() and (ts at time zone (select timezone from settings where id = 1 and org_id = current_org_id()))::date
          between period_start and period_end)
$function$;

CREATE OR REPLACE FUNCTION public.guard_locked_shift()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d date := coalesce(new.shift_date, old.shift_date);
begin
  if exists (select 1 from locked_periods where org_id = coalesce(new.org_id, old.org_id) and d between period_start and period_end) then
    raise exception 'This pay period is locked';
  end if;
  return coalesce(new, old);
end $function$;

CREATE OR REPLACE FUNCTION public.dbs_status_check(p_staff uuid, p_organisation text, p_checker_forename text, p_checker_surname text, p_consent boolean, p_surname text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  p staff_profiles;
  s staff;
  cert text; sur text; url text;
  v_http int; v_content text; doc xml;
  v_type text; v_status text; v_fore text; v_sur text; v_print text;
  out_status text; detail text;
begin
  if not is_admin() then raise exception 'Only admins can run DBS status checks'; end if;
  if p_consent is not true then raise exception 'Confirm you have the person''s consent to check their DBS status'; end if;
  if coalesce(trim(p_organisation), '') = '' or coalesce(trim(p_checker_forename), '') = '' or coalesce(trim(p_checker_surname), '') = '' then
    raise exception 'Organisation name and your forename and surname are needed for a DBS status check';
  end if;
  select * into s from staff where id = p_staff and org_id = current_org_id();
  select * into p from staff_profiles where staff_id = p_staff;
  if s.id is null then raise exception 'Staff member not found'; end if;
  cert := regexp_replace(coalesce(p.dbs_certificate_number, ''), '\D', '', 'g');
  if cert !~ '^\d{12}$' then raise exception '%: no 12-digit DBS certificate number on file', s.name; end if;
  if p.date_of_birth is null then raise exception '%: no date of birth on file (they can add it under My details)', s.name; end if;
  sur := coalesce(nullif(trim(p_surname), ''), regexp_replace(trim(coalesce(nullif(p.full_name, ''), s.name)), '^.*\s', ''));

  url := 'https://secure.crbonline.gov.uk/crsc/api/status/' || cert
      || '?dateOfBirth=' || urlencode(to_char(p.date_of_birth, 'DD/MM/YYYY'))
      || '&surname=' || urlencode(upper(sur))
      || '&hasAgreedTermsAndConditions=true'
      || '&organisationName=' || urlencode(trim(p_organisation))
      || '&employeeSurname=' || urlencode(trim(p_checker_surname))
      || '&employeeForename=' || urlencode(trim(p_checker_forename));

  begin
    perform http_set_curlopt('CURLOPT_TIMEOUT_MS', '20000');
    select r.status, r.content into v_http, v_content from http_get(url) r;
  exception when others then
    detail := 'Could not reach the DBS service: ' || sqlerrm;
  end;

  if v_http is not null then
    begin
      doc := xmlparse(document v_content);
      v_type   := (xpath('//statusCheckResultType/text()', doc))[1]::text;
      v_status := (xpath('//status/text()', doc))[1]::text;
      v_fore   := (xpath('//forename/text()', doc))[1]::text;
      v_sur    := (xpath('//surname/text()', doc))[1]::text;
      v_print  := (xpath('//printDate/text()', doc))[1]::text;
    exception when others then
      detail := 'Unexpected reply from the DBS service (HTTP ' || v_http || '): ' || left(coalesce(v_content, ''), 200);
    end;
  end if;

  out_status := case
    when v_type = 'SUCCESS' and v_status in ('BLANK_NO_NEW_INFO', 'NON_BLANK_NO_NEW_INFO', 'NEW_INFO') then v_status
    when v_type is not null then 'NO_MATCH'
    else 'ERROR' end;
  if out_status = 'NO_MATCH' then
    detail := 'No match (' || coalesce(v_status, v_type) || '): not on the Update Service, subscription lapsed, or the certificate number, date of birth or surname ('
              || sur || ') don''t match the certificate';
  end if;

  insert into dbs_status_checks (staff_id, checked_by, certificate_number, organisation, checker_name, result_type, status,
                                 forename, surname, print_date, http_status, detail)
  values (p_staff, current_staff_id(), cert, trim(p_organisation), trim(p_checker_forename) || ' ' || trim(p_checker_surname),
          v_type, out_status, v_fore, v_sur, case when v_print ~ '^\d{4}-\d\d-\d\d$' then v_print::date end, v_http, detail);

  update staff_profiles set dbs_status = out_status, dbs_status_checked_at = now(), dbs_status_detail = detail,
         dbs_checked_on = case when out_status in ('BLANK_NO_NEW_INFO', 'NON_BLANK_NO_NEW_INFO') then current_date else dbs_checked_on end
   where staff_id = p_staff;

  return jsonb_build_object('status', out_status, 'result_type', v_type, 'detail', detail, 'surname', sur,
                            'print_date', v_print, 'checked_at', now());
end $function$;

CREATE OR REPLACE FUNCTION public.recon_set_wp_login(p_user text, p_pass text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not is_admin() then raise exception 'Only admins can do this'; end if;
  insert into recon_secrets (org_id, id, wp_user, wp_pass, updated_at) values (current_org_id(), 1, nullif(trim(p_user), ''), nullif(trim(p_pass), ''), now())
  on conflict (org_id) do update set wp_user = excluded.wp_user, wp_pass = excluded.wp_pass, updated_at = now();
end $function$;

CREATE OR REPLACE FUNCTION public.recon_wp_login_saved()
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select is_admin() and exists (select 1 from recon_secrets where org_id = current_org_id() and wp_user is not null and wp_pass is not null);
$function$;

CREATE OR REPLACE FUNCTION public.recon_get_wp_login() RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare s recon_secrets;
begin
  if not is_admin() then raise exception 'Only admins can do this'; end if;
  select * into s from recon_secrets where org_id = current_org_id();
  if s.wp_user is null or s.wp_pass is null then return null; end if;
  return jsonb_build_object('user', s.wp_user, 'pass', s.wp_pass);
end $function$;

CREATE OR REPLACE FUNCTION public.recon_sync_woo_page(p_site text, p_page integer, p_after timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  sec recon_secrets;
  org uuid;
  base text;
  url text;
  resp record;
  body jsonb;
  pages int := 1;
  n int := 0;
  o jsonb;
  ln jsonb;
  refunded_ids int[];
  since timestamptz;
begin
  org := (select org_id from clubs where slug = p_site and active);
  if org is null then raise exception 'Unknown site %', p_site; end if;
  -- admins of the club's franchisee, or the daily pg_cron job
  if not ((is_admin() and org = current_org_id()) or session_user in ('postgres', 'supabase_admin')) then raise exception 'Only admins can do this'; end if;
  select * into sec from recon_secrets where org_id = org;
  if sec.wp_user is null or sec.wp_pass is null then raise exception 'Save the WordPress login on the Payments page first'; end if;
  base := (select rtrim(website, '/') from clubs where slug = p_site and active);
  if base is null then raise exception 'Unknown site %', p_site; end if;
  since := coalesce(p_after, (select start_date from recon_settings where org_id = org)::timestamptz);
  url := base || '/wp-json/wc/v3/orders?per_page=100&page=' || p_page || '&orderby=id&order=asc'
      || '&modified_after=' || urlencode(to_char(since at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'))
      || '&_fields=id,number,status,date_created_gmt,total,payment_method,payment_method_title,billing,refunds,line_items,meta_data';
  perform http_set_curlopt('CURLOPT_TIMEOUT_MS', '25000');
  select * into resp from http((
    'GET', url,
    array[http_header('Authorization', 'Basic ' || replace(encode(convert_to(sec.wp_user || ':' || sec.wp_pass, 'UTF8'), 'base64'), E'\n', ''))],
    null, null)::http_request);
  if resp.status <> 200 then
    raise exception 'WooCommerce (%) answered %: %', p_site, resp.status, left(coalesce(resp.content, ''), 200);
  end if;
  select coalesce((select h.value::int from unnest(resp.headers) h where lower(h.field) = 'x-wp-totalpages' limit 1), 1) into pages;
  body := resp.content::jsonb;
  for o in select * from jsonb_array_elements(body) loop
    insert into recon_orders (org_id, site, order_id, number, status, created_at, total, refunded, payment_method, payment_title, parent, email, phone, children, booking_id, previous_booking, synced_at)
    values (
      org, p_site, (o->>'id')::int, o->>'number', o->>'status',
      nullif(o->>'date_created_gmt', '')::timestamp at time zone 'UTC',
      nullif(o->>'total', '')::numeric,
      coalesce((select sum(abs((r->>'total')::numeric)) from jsonb_array_elements(coalesce(o->'refunds', '[]')) r), 0),
      o->>'payment_method', o->>'payment_method_title',
      nullif(trim(coalesce(o->'billing'->>'first_name', '') || ' ' || coalesce(o->'billing'->>'last_name', '')), ''),
      nullif(o->'billing'->>'email', ''),
      nullif(o->'billing'->>'phone', ''),
      (select string_agg(distinct m->>'value', ', ') from jsonb_array_elements(coalesce(o->'line_items', '[]')) li,
              jsonb_array_elements(coalesce(li->'meta_data', '[]')) m where lower(m->>'key') = 'child'),
      (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(o->'meta_data', '[]')) m where m->>'key' = 'booking_id' limit 1),
      (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(o->'meta_data', '[]')) m where m->>'key' = 'previous_booking' limit 1),
      now())
    on conflict (site, order_id) do update set
      number = excluded.number, status = excluded.status, created_at = excluded.created_at, total = excluded.total,
      refunded = excluded.refunded, payment_method = excluded.payment_method, payment_title = excluded.payment_title,
      parent = excluded.parent, email = excluded.email, phone = excluded.phone, children = excluded.children,
      booking_id = excluded.booking_id, previous_booking = excluded.previous_booking, synced_at = now();
    -- each booked session (one line item = one child, one day, AM or PM) for the Attending children page
    delete from booking_lines where site = p_site and order_id = (o->>'id')::int;
    select coalesce(array_agg((rl->>'id')::int), '{}') into refunded_ids
      from jsonb_array_elements(coalesce(o->'refunds', '[]')) r, jsonb_array_elements(coalesce(r->'line_items', '[]')) rl;
    for ln in select * from jsonb_array_elements(coalesce(o->'line_items', '[]')) loop
      insert into booking_lines (org_id, site, line_id, order_id, day, child, child_id, slot, timetable, activity, social_worker, refunded)
      select org, p_site, (ln->>'id')::int, (o->>'id')::int,
        (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = 'Date' limit 1)::date,
        (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = 'Child' limit 1),
        (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = '_child_id' limit 1),
        (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = 'Timeslot' limit 1),
        (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = 'Timetable' limit 1),
        ln->>'name',
        (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = '_child_social_worker' limit 1),
        (ln->>'id')::int = any(refunded_ids)
      where exists (select 1 from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = 'Date' and m->>'value' ~ '^\d{4}-\d{2}-\d{2}$')
      on conflict (site, line_id) do nothing;
    end loop;
    n := n + 1;
  end loop;
  return jsonb_build_object('saved', n, 'pages', pages);
end $function$;

-- daily order fetch: each franchisee's clubs with its own WordPress login and start date
create or replace function recon_sync_woo_all() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  o uuid; site text; page int; r jsonb; total int := 0; since timestamptz; started timestamptz;
begin
  for o in select distinct org_id from clubs where active loop
    started := now();
    since := (select coalesce(woo_synced_at - interval '3 days', start_date::timestamptz) from recon_settings where org_id = o);
    begin
      for site in select slug from clubs where active and org_id = o order by sort, name loop
        page := 1;
        loop
          r := recon_sync_woo_page(site, page, since);
          total := total + (r->>'saved')::int;
          exit when page >= (r->>'pages')::int or (r->>'saved')::int = 0;
          page := page + 1;
        end loop;
      end loop;
      update recon_settings set woo_synced_at = started, woo_last_error = null where org_id = o;
    exception when others then
      update recon_settings set woo_last_error = sqlerrm where org_id = o;   -- one franchisee's problem doesn't stop the others
    end;
  end loop;
  return jsonb_build_object('saved', total);
end $$;
revoke all on function recon_sync_woo_all() from public, anon, authenticated;
