-- Fun Fest Hub — migration 049: staff app › Children can show another day (testing switch)
-- Run once in Supabase (after 048): SQL Editor → New query → paste → Run. Safe to run again.
-- Setup › Staff rules › "Staff app: let staff pick another day (testing)" sets orgs.details.staffScanAnyDay.
-- While it's on, the Children tab has a date picker and staff can see totals and scan for that day; when it's off
-- (normal use) only today is allowed. Admins can always pick a day.

-- the day to use: today, or p_day when allowed
create or replace function staff_scan_day(p_day date) returns date
language plpgsql stable security definer set search_path = public as $$
declare today date := (now() at time zone 'Europe/London')::date;
begin
  if p_day is null or p_day = today then return today; end if;
  if is_admin() or coalesce((select (details->>'staffScanAnyDay')::boolean from orgs where id = current_org_id()), false) then return p_day; end if;
  raise exception 'Only today can be used';
end $$;
revoke execute on function staff_scan_day(date) from public, anon, authenticated;

drop function if exists staff_scan_family(text, child_codes);
drop function if exists staff_booked_today(text);
create or replace function staff_booked_on(p_club text, p_day date)
returns table (child_key text, child_name text, orders text, parent text, family_key text)
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(bl.child_id, ''), lower(regexp_replace(coalesce(nullif(bl.child, ''), 'Unnamed child'), '\s+', ' ', 'g'))),
         min(coalesce(nullif(bl.child, ''), 'Unnamed child')),
         string_agg(distinct coalesce(ro.number::text, ro.order_id::text), ', '),
         min(ro.parent),
         min(coalesce(nullif(lower(trim(ro.email)), ''), 'order:' || coalesce(ro.number::text, ro.order_id::text)))
  from booking_lines bl
  join recon_orders ro on ro.org_id = bl.org_id and ro.site = bl.site and ro.order_id = bl.order_id
  where bl.org_id = current_org_id() and bl.site = p_club and not bl.refunded and bl.day = p_day
    and coalesce(ro.status, '') not in ('cancelled', 'refunded', 'failed', 'trash', 'pending')
  group by 1
$$;
revoke execute on function staff_booked_on(text, date) from public, anon, authenticated;

create or replace function staff_scan_family(p_club text, p_day date, c child_codes)
returns table (child_key text, child_name text, orders text, parent text, family_key text)
language sql stable security definer set search_path = public as $$
  select * from staff_booked_on(p_club, p_day) b
  where (c.family_key like 'child:%' and b.child_key = substr(c.family_key, 7)) or b.family_key = c.family_key
$$;
revoke execute on function staff_scan_family(text, date, child_codes) from public, anon, authenticated;

drop function if exists staff_register_summary(text);
create or replace function staff_register_summary(p_club text, p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date; r jsonb;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only check children in at your own club'; end if;
  d := staff_scan_day(p_day);
  with b as (select child_key from staff_booked_on(p_club, d)),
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

drop function if exists staff_scan_lookup(text, text);
create or replace function staff_scan_lookup(p_club text, p_code text, p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date; c child_codes; kids jsonb;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only check children in at your own club'; end if;
  d := staff_scan_day(p_day);
  select * into c from child_codes where org_id = current_org_id() and club = p_club and code = upper(trim(p_code));
  if not found then return jsonb_build_object('status', 'unknown'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('key', f.child_key, 'name', f.child_name,
           'arrived_at', a.arrived_at, 'departed_at', a.departed_at, 'absent', a.absent_at is not null and a.arrived_at is null)
           order by f.child_name), '[]')
    into kids
    from staff_scan_family(p_club, d, c) f
    left join attendance a on a.org_id = current_org_id() and a.club = p_club and a.day = d and a.child_key = f.child_key;
  if jsonb_array_length(kids) = 0 then
    return jsonb_build_object('status', 'not_booked', 'name', coalesce(c.parent_name, c.child_name, 'This family'));
  end if;
  return jsonb_build_object('status', 'ok', 'parent', (select min(parent) from staff_scan_family(p_club, d, c)), 'children', kids);
end $$;

drop function if exists staff_scan_mark(text, text, text, text[], text, text);
create or replace function staff_scan_mark(p_club text, p_code text, p_action text, p_keys text[], p_who text, p_signature text, p_day date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o uuid := current_org_id(); d date; c child_codes; k record; a attendance; done text[] := '{}';
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only check children in at your own club'; end if;
  if p_action not in ('arrive', 'depart') then raise exception 'Unknown action'; end if;
  d := staff_scan_day(p_day);
  select * into c from child_codes where org_id = o and club = p_club and code = upper(trim(p_code));
  if not found then raise exception 'Code not recognised'; end if;
  for k in select * from staff_scan_family(p_club, d, c) f where f.child_key = any(p_keys) loop
    select * into a from attendance where org_id = o and club = p_club and day = d and child_key = k.child_key;
    if p_action = 'arrive' then
      if a.arrived_at is not null then continue; end if;
      insert into attendance (org_id, club, day, child_key, child_name, order_numbers, arrived_at, dropped_off_by, arrival_signature, absent_at, absent_note)
      values (o, p_club, d, k.child_key, k.child_name, k.orders, now(), nullif(trim(p_who), ''), p_signature, null, null)
      on conflict (club, day, child_key) do update set arrived_at = excluded.arrived_at, dropped_off_by = excluded.dropped_off_by,
        arrival_signature = excluded.arrival_signature, absent_at = null, absent_note = null, child_name = excluded.child_name,
        order_numbers = excluded.order_numbers;
    else
      if a.arrived_at is null or a.departed_at is not null then continue; end if;
      update attendance set departed_at = now(), collected_by = nullif(trim(p_who), ''), departure_signature = p_signature where id = a.id;
    end if;
    done := done || k.child_name;
  end loop;
  if cardinality(done) = 0 then raise exception 'Nothing to do: those children are already %', case when p_action = 'arrive' then 'signed in' else 'signed out (or not here)' end; end if;
  return jsonb_build_object('names', done, 'action', p_action);
end $$;

revoke execute on function staff_register_summary(text, date) from public, anon;
revoke execute on function staff_scan_lookup(text, text, date) from public, anon;
revoke execute on function staff_scan_mark(text, text, text, text[], text, text, date) from public, anon;
grant execute on function staff_register_summary(text, date) to authenticated;
grant execute on function staff_scan_lookup(text, text, date) to authenticated;
grant execute on function staff_scan_mark(text, text, text, text[], text, text, date) to authenticated;
