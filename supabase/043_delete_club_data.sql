-- Fun Fest Hub — migration 043: delete all of one club's data (Setup › Business and clubs › 🗑 Delete club data)
-- Run once in Supabase (after 042): SQL Editor → New query → paste → Run. Safe to run again.
--  • admin_club_delete_preview(slug): what would be deleted (counts) and a fresh random 6-digit code (valid 10 minutes,
--    for the admin who asked for it).
--  • admin_delete_club(slug, code): with the right code, deletes the club and everything belonging to it, and writes
--    a line to data_deletions (who, when, what, how many). Staff records, files and franchisee settings are kept.
--  • data_deletions can't be changed or deleted by anyone through the app or the API (a trigger refuses it).

create table if not exists data_deletions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  kind text not null default 'club',
  target text not null,                 -- club slug
  target_name text,
  counts jsonb not null default '{}',   -- rows deleted per kind of data
  by_staff uuid,                        -- no foreign key: kept even if the staff record goes
  by_name text,
  by_email text,
  at timestamptz not null default clock_timestamp()
);
create index if not exists data_deletions_at on data_deletions (org_id, at);
alter table data_deletions enable row level security;
drop policy if exists data_deletions_read on data_deletions;
create policy data_deletions_read on data_deletions for select to authenticated using ((select is_admin()));
drop policy if exists data_deletions_org on data_deletions;
create policy data_deletions_org on data_deletions as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke insert, update, delete, truncate on data_deletions from anon, authenticated;

create or replace function data_deletions_keep() returns trigger language plpgsql as $$
begin
  raise exception 'The deletion record can''t be changed or deleted';
end $$;
drop trigger if exists data_deletions_keep on data_deletions;
create trigger data_deletions_keep before update or delete on data_deletions
  for each row execute function data_deletions_keep();
drop trigger if exists data_deletions_keep_truncate on data_deletions;
create trigger data_deletions_keep_truncate before truncate on data_deletions
  for each statement execute function data_deletions_keep();

-- one-time codes (only the functions below read or write them)
create table if not exists club_delete_codes (
  org_id uuid not null references orgs(id),
  club_slug text not null,
  staff_id uuid not null,
  code text not null,
  expires_at timestamptz not null,
  primary key (org_id, club_slug, staff_id)
);
alter table club_delete_codes enable row level security;
revoke all on club_delete_codes from anon, authenticated;

-- What belongs to a club (o = franchisee, s = club slug). Parent credits: those used on the club's orders, and
-- given credits for parents who only ever booked at this club.
create or replace function club_data_counts(o uuid, s text) returns jsonb
language sql stable security definer set search_path = public as $$
  with v as (select id from sites where org_id = o and club_slug = s),
  only_here as (select distinct lower(email) e from recon_orders r where org_id = o and site = s and email is not null
                and not exists (select 1 from recon_orders x where x.org_id = o and x.site <> s and lower(x.email) = lower(r.email)))
  select jsonb_build_object(
    'venues', (select count(*) from v),
    'rota shifts', (select count(*) from planned_shifts where org_id = o and site_id in (select id from v)),
    'timesheet entries', (select count(*) from time_entries where org_id = o and site_id in (select id from v)),
    'website orders', (select count(*) from recon_orders where org_id = o and site = s),
    'booking lines', (select count(*) from booking_lines where org_id = o and site = s),
    'card payments', (select count(*) from pp_payments where org_id = o and site = s),
    'payment notes and overrides', (select count(*) from recon_overrides where org_id = o and (site = s or site = 'note:' || s)),
    'AutoPay lines', (select count(*) from autopay_lines where org_id = o and site = s),
    'parent credits', (select count(*) from parent_credits where org_id = o and (site = s or (site is null and parent_email in (select e from only_here)))),
    'SEND requests', (select count(*) from send_requests where org_id = o and site = s),
    'attendance register', (select count(*) from attendance where org_id = o and club = s),
    'attendance history', (select count(*) from attendance_log where org_id = o and club = s),
    'accident forms', (select count(*) from accident_reports where org_id = o and club = s)
  )
$$;
revoke execute on function club_data_counts(uuid, text) from public, anon, authenticated;

create or replace function admin_club_delete_preview(p_slug text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := current_org_id(); me uuid := current_staff_id(); c clubs; v_code text;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into c from clubs where org_id = o and slug = p_slug;
  if not found then raise exception 'Club not found'; end if;
  v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
  insert into club_delete_codes (org_id, club_slug, staff_id, code, expires_at)
  values (o, p_slug, me, v_code, now() + interval '10 minutes')
  on conflict (org_id, club_slug, staff_id) do update set code = excluded.code, expires_at = excluded.expires_at;
  return jsonb_build_object('club', c.name, 'code', v_code, 'counts', club_data_counts(o, p_slug));
end $$;

create or replace function admin_delete_club(p_slug text, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := current_org_id(); me uuid := current_staff_id(); c clubs; k club_delete_codes; n jsonb; who staff;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into c from clubs where org_id = o and slug = p_slug;
  if not found then raise exception 'Club not found'; end if;
  select * into k from club_delete_codes where org_id = o and club_slug = p_slug and staff_id = me;
  if not found or k.expires_at < now() then raise exception 'The code has expired: start again to get a new one'; end if;
  if trim(coalesce(p_code, '')) <> k.code then raise exception 'The code doesn''t match'; end if;
  delete from club_delete_codes where org_id = o and club_slug = p_slug;
  n := club_data_counts(o, p_slug);
  select * into who from staff where id = me;

  delete from parent_credits where org_id = o and (site = p_slug or (site is null and parent_email in (
    select distinct lower(email) from recon_orders r where org_id = o and site = p_slug and email is not null
      and not exists (select 1 from recon_orders x where x.org_id = o and x.site <> p_slug and lower(x.email) = lower(r.email)))));
  delete from autopay_lines where org_id = o and site = p_slug;
  delete from send_requests where org_id = o and site = p_slug;
  delete from pp_payments where org_id = o and site = p_slug;
  delete from recon_overrides where org_id = o and (site = p_slug or site = 'note:' || p_slug);
  delete from booking_lines where org_id = o and site = p_slug;
  delete from recon_orders where org_id = o and site = p_slug;
  delete from attendance_log where org_id = o and club = p_slug;
  delete from attendance where org_id = o and club = p_slug;
  delete from accident_reports where org_id = o and club = p_slug;
  -- timesheets (their change history and correction requests go with them), rota, venues
  delete from time_entries where org_id = o and site_id in (select id from sites where org_id = o and club_slug = p_slug);
  update staff set site_ids = array(select x from unnest(site_ids) x where x not in (select id from sites where org_id = o and club_slug = p_slug))
   where org_id = o and site_ids && array(select id from sites where org_id = o and club_slug = p_slug);
  delete from sites where org_id = o and club_slug = p_slug;   -- rota shifts go with the venues
  delete from clubs where org_id = o and slug = p_slug;

  insert into data_deletions (org_id, kind, target, target_name, counts, by_staff, by_name, by_email)
  values (o, 'club', p_slug, c.name, n, me, who.name, coalesce(who.email, auth.jwt()->>'email'));
  return n;
end $$;
revoke execute on function admin_club_delete_preview(text) from public, anon;
revoke execute on function admin_delete_club(text, text) from public, anon;
grant execute on function admin_club_delete_preview(text) to authenticated;
grant execute on function admin_delete_club(text, text) to authenticated;
