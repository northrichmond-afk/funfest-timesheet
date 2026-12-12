-- Fun Fest Hub — migration 047: staff can check children in and out by scanning their QR code (staff app › Children)
-- Run once in Supabase (after 046): SQL Editor → New query → paste → Run. Safe to run again.
-- Staff never get the list of children: only today's totals, and the one child whose code they scan.
--  • staff_register_summary(club): today's totals (booked, here now, not arrived, absent, gone home).
--  • staff_scan_lookup(club, code): who the code belongs to and whether they've arrived / gone home today.
--  • staff_scan_mark(club, code, action, who, signature): marks arrived or departed (with who dropped off /
--    collected and the signature), exactly like the admin register; the history records the staff member.
-- Staff can use the clubs of their venues; admins any club. Only Invited / Active staff.

create or replace function staff_scan_club_ok(p_club text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff s where s.id = current_staff_id() and s.status in ('invited', 'active')
    and (s.role = 'admin' or exists (select 1 from sites v where v.org_id = s.org_id and v.club_slug = p_club
      and (v.id = s.default_site_id or v.id = any(s.site_ids)))))
$$;
revoke execute on function staff_scan_club_ok(text) from public, anon;

-- children booked at a club today (London date): key as the admin register makes it
create or replace function staff_booked_today(p_club text) returns table (child_key text, child_name text, orders text, parent text)
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(bl.child_id, ''), lower(regexp_replace(coalesce(nullif(bl.child, ''), 'Unnamed child'), '\s+', ' ', 'g'))),
         min(coalesce(nullif(bl.child, ''), 'Unnamed child')),
         string_agg(distinct coalesce(ro.number::text, ro.order_id::text), ', '),
         min(ro.parent)
  from booking_lines bl
  join recon_orders ro on ro.org_id = bl.org_id and ro.site = bl.site and ro.order_id = bl.order_id
  where bl.org_id = current_org_id() and bl.site = p_club and not bl.refunded
    and bl.day = (now() at time zone 'Europe/London')::date
    and coalesce(ro.status, '') not in ('cancelled', 'refunded', 'failed', 'trash', 'pending')
  group by 1
$$;
revoke execute on function staff_booked_today(text) from public, anon, authenticated;

create or replace function staff_register_summary(p_club text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Europe/London')::date; r jsonb;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only check children in at your own club'; end if;
  with b as (select child_key from staff_booked_today(p_club)),
  a as (select at.* from attendance at join b using (child_key) where at.org_id = current_org_id() and at.club = p_club and at.day = d)
  select jsonb_build_object('day', d,
    'booked', (select count(*) from b),
    'arrived', (select count(*) from a where arrived_at is not null),
    'here', (select count(*) from a where arrived_at is not null and departed_at is null),
    'absent', (select count(*) from a where absent_at is not null and arrived_at is null),
    'gone', (select count(*) from a where departed_at is not null))
  into r;
  return r || jsonb_build_object('not_arrived', (r->>'booked')::int - (r->>'arrived')::int - (r->>'absent')::int);
end $$;

create or replace function staff_scan_lookup(p_club text, p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Europe/London')::date; c child_codes; k record; a attendance;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only check children in at your own club'; end if;
  select * into c from child_codes where org_id = current_org_id() and club = p_club and code = upper(trim(p_code));
  if not found then return jsonb_build_object('status', 'unknown'); end if;
  select * into k from staff_booked_today(p_club) b where b.child_key = c.child_key;
  if not found then return jsonb_build_object('status', 'not_booked', 'name', c.child_name); end if;
  select * into a from attendance where org_id = current_org_id() and club = p_club and day = d and child_key = c.child_key;
  return jsonb_build_object('status', 'ok', 'name', k.child_name, 'parent', k.parent,
    'arrived_at', a.arrived_at, 'departed_at', a.departed_at, 'absent', a.absent_at is not null and a.arrived_at is null);
end $$;

create or replace function staff_scan_mark(p_club text, p_code text, p_action text, p_who text, p_signature text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o uuid := current_org_id(); d date := (now() at time zone 'Europe/London')::date; c child_codes; k record; a attendance;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only check children in at your own club'; end if;
  if p_action not in ('arrive', 'depart') then raise exception 'Unknown action'; end if;
  select * into c from child_codes where org_id = o and club = p_club and code = upper(trim(p_code));
  if not found then raise exception 'Code not recognised'; end if;
  select * into k from staff_booked_today(p_club) b where b.child_key = c.child_key;
  if not found then raise exception '% isn''t booked today', c.child_name; end if;
  select * into a from attendance where org_id = o and club = p_club and day = d and child_key = c.child_key;
  if p_action = 'arrive' then
    if a.arrived_at is not null then raise exception '% already arrived at %', k.child_name, to_char(a.arrived_at at time zone 'Europe/London', 'HH24:MI'); end if;
    insert into attendance (org_id, club, day, child_key, child_name, order_numbers, arrived_at, dropped_off_by, arrival_signature, absent_at, absent_note)
    values (o, p_club, d, c.child_key, k.child_name, k.orders, now(), nullif(trim(p_who), ''), p_signature, null, null)
    on conflict (club, day, child_key) do update set arrived_at = excluded.arrived_at, dropped_off_by = excluded.dropped_off_by,
      arrival_signature = excluded.arrival_signature, absent_at = null, absent_note = null, child_name = excluded.child_name,
      order_numbers = excluded.order_numbers;
  else
    if a.arrived_at is null then raise exception '% hasn''t been marked as arrived today', k.child_name; end if;
    if a.departed_at is not null then raise exception '% already went home at %', k.child_name, to_char(a.departed_at at time zone 'Europe/London', 'HH24:MI'); end if;
    update attendance set departed_at = now(), collected_by = nullif(trim(p_who), ''), departure_signature = p_signature where id = a.id;
  end if;
  return jsonb_build_object('name', k.child_name, 'action', p_action);
end $$;

revoke execute on function staff_register_summary(text) from public, anon;
revoke execute on function staff_scan_lookup(text, text) from public, anon;
revoke execute on function staff_scan_mark(text, text, text, text, text) from public, anon;
grant execute on function staff_register_summary(text) to authenticated;
grant execute on function staff_scan_lookup(text, text) to authenticated;
grant execute on function staff_scan_mark(text, text, text, text, text) to authenticated;
