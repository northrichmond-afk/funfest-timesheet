-- Fun Fest Timesheet — migration 034: SEND bookings (children with special needs or allergies)
-- Run once in Supabase (after 033): SQL Editor → New query → paste → Run. Safe to run again.
--
-- The website emails the club "<Club> SEND Booking - <order number>" for each booking with a child who
-- may need extra support. A small Google Apps Script in the club's Google account (docs/send-bookings.gs)
-- checks every 15 minutes and, once a day at the time set on Admin › Settings, finds new such emails,
-- emails the parent the template from Settings asking for details, and records it here.
-- The script signs in with a key made on Settings (only its SHA-256 hash is stored here).

-- 1. What was asked, and what the parent told us (admins only, each franchisee its own)
create table if not exists send_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  site text not null,                       -- club slug
  order_number text not null,
  order_id int,
  parent_name text,
  parent_email text,
  children text,
  dates text,                               -- what was booked (from the SEND email)
  ehcp text,                                -- the EHCP line of the SEND email, if any
  emailed_at timestamptz,                   -- when the parent was asked for details
  email_error text,                         -- why it couldn't be sent (e.g. order not found, no email)
  status text not null default 'asked' check (status in ('asked', 'received', 'not needed')),
  details text,                             -- needs / allergies / support, typed in from the parent's reply
  found_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, site, order_number)
);
alter table send_requests enable row level security;
drop policy if exists send_requests_admin on send_requests;
create policy send_requests_admin on send_requests for all to authenticated
  using ((select is_admin())) with check ((select is_admin()));
drop policy if exists send_requests_org on send_requests;
create policy send_requests_org on send_requests as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on send_requests from anon;

-- 2. Settings: time of day, the email template, the script's key, last run
alter table settings add column if not exists send_scan_time text not null default '18:00' check (send_scan_time ~ '^[0-2][0-9]:[0-5][0-9]$');
alter table settings add column if not exists send_scan_on boolean not null default true;
alter table settings add column if not exists send_subject text not null default 'Your booking at {club} (#{order}): about {children}';
alter table settings add column if not exists send_body text not null default
'Dear {parent_first_name},

Thank you for booking {children} with {club} (booking #{order}).

Your booking says {children} may need some extra support. So that we can look after them well, please reply to this email with:

- any special educational needs or disabilities, and what helps them
- any allergies or medical conditions, and any medication they take
- whether they have an EHCP or a care plan (please attach it if you can)
- anything else we should know, such as triggers or things that calm them

Dates booked:
{dates}

If you would rather talk, please call us.

Kind regards,
{club}';
alter table settings add column if not exists send_key_hash text;
alter table settings add column if not exists send_last_run timestamptz;
alter table settings add column if not exists send_run_now boolean not null default false;
alter table settings add column if not exists send_last_result text;

-- 3. Admin: make a new key for the script (shown once; only its hash is kept)
create or replace function send_new_key() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare k text := encode(gen_random_bytes(24), 'hex');
begin
  if not is_admin() then raise exception 'Only admins can do this'; end if;
  update settings set send_key_hash = encode(digest(k, 'sha256'), 'hex') where id = 1 and org_id = current_org_id();
  return k;
end $$;
revoke all on function send_new_key() from public, anon;
grant execute on function send_new_key() to authenticated;

-- the franchisee a script key belongs to (null if none)
create or replace function send_org_for_key(p_key text) returns uuid
language sql security definer stable set search_path = public, extensions as $$
  select org_id from settings where p_key is not null and length(p_key) >= 32
    and send_key_hash = encode(digest(p_key, 'sha256'), 'hex') limit 1;
$$;
revoke all on function send_org_for_key(text) from public, anon, authenticated;

-- 4. The script: is it time to run, and with what template?
create or replace function send_script_config(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := send_org_for_key(p_key); s settings; nowl timestamp; due boolean;
begin
  if o is null then raise exception 'Unknown key'; end if;
  select * into s from settings where id = 1 and org_id = o;
  nowl := now() at time zone coalesce(s.timezone, 'Europe/London');
  due := s.send_run_now or (s.send_scan_on and to_char(nowl, 'HH24:MI') >= s.send_scan_time
         and (s.send_last_run is null or (s.send_last_run at time zone coalesce(s.timezone, 'Europe/London'))::date < nowl::date));
  return jsonb_build_object('due', due, 'subject', s.send_subject, 'body', s.send_body,
    'clubs', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'name', name, 'label', label)), '[]') from clubs where org_id = o and active));
end $$;

-- 5. The script: who booked these orders? p_refs = [{ "club": "North Richmond", "number": "2919" }, …]
create or replace function send_orders(p_key text, p_refs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := send_org_for_key(p_key); out jsonb := '[]'; r jsonb; v_site text; ord recon_orders;
begin
  if o is null then raise exception 'Unknown key'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_refs, '[]')) loop
    v_site := (select slug from clubs where org_id = o and active
      and (lower(label) = lower(r->>'club') or lower(name) = lower(r->>'club') or lower(name) like '%' || lower(r->>'club'))
      order by sort limit 1);
    ord := null;
    if v_site is not null then
      select * into ord from recon_orders where org_id = o and recon_orders.site = v_site and number = r->>'number' limit 1;
    end if;
    out := out || jsonb_build_array(jsonb_build_object('club', r->>'club', 'number', r->>'number', 'site', v_site,
      'found', ord.order_id is not null, 'order_id', ord.order_id, 'parent', ord.parent, 'email', ord.email, 'children', ord.children,
      'done', exists (select 1 from send_requests q where q.org_id = o and q.site = v_site and q.order_number = r->>'number')));
  end loop;
  return out;
end $$;

-- 6. The script: record what it did. p_items = [{ site, number, order_id, parent, email, children, dates, ehcp, emailed (bool), error }]
create or replace function send_log(p_key text, p_items jsonb, p_result text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := send_org_for_key(p_key); i jsonb;
begin
  if o is null then raise exception 'Unknown key'; end if;
  for i in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    insert into send_requests (org_id, site, order_number, order_id, parent_name, parent_email, children, dates, ehcp, emailed_at, email_error)
    values (o, i->>'site', i->>'number', nullif(i->>'order_id', '')::int, i->>'parent', lower(i->>'email'), i->>'children', i->>'dates',
            nullif(i->>'ehcp', ''), case when (i->>'emailed')::boolean then now() end, nullif(i->>'error', ''))
    on conflict (org_id, site, order_number) do update set
      emailed_at = coalesce(send_requests.emailed_at, excluded.emailed_at),
      email_error = case when excluded.emailed_at is not null then null else excluded.email_error end,
      dates = coalesce(excluded.dates, send_requests.dates), ehcp = coalesce(excluded.ehcp, send_requests.ehcp), updated_at = now();
  end loop;
  update settings set send_last_run = now(), send_run_now = false, send_last_result = p_result where id = 1 and org_id = o;
end $$;

-- the script calls these without a login (anon), so each checks the key itself
revoke all on function send_script_config(text) from public;
revoke all on function send_orders(text, jsonb) from public;
revoke all on function send_log(text, jsonb, text) from public;
grant execute on function send_script_config(text) to anon, authenticated;
grant execute on function send_orders(text, jsonb) to anon, authenticated;
grant execute on function send_log(text, jsonb, text) to anon, authenticated;
