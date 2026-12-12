-- Fun Fest Hub — migration 051: staff with the Children permission see the day's register and can sign children in/out
-- Run once in Supabase (after 050): SQL Editor → New query → paste → Run. Safe to run again.
--  • staff_register_list(club, day): the children booked that day (name, age group, session, arrived / gone home /
--    absent, who dropped off / collected, and a SEND / allergy flag with the first line of the needs). No parent
--    contact details.
--  • staff_mark_child(club, child, action, who, signature, day): sign one child in or out from the list, the same
--    way as after a scan (same rules, same register and history).
-- Both need the Children permission (Setup › Roles and permissions) and a venue at that club (staff_scan_club_ok);
-- days other than today only while the testing switch allows it (staff_scan_day).

create or replace function staff_register_list(p_club text, p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o uuid := current_org_id(); d date; r jsonb;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only see the register of your own club'; end if;
  d := staff_scan_day(p_day);
  with b as (
    select coalesce(nullif(bl.child_id, ''), lower(regexp_replace(coalesce(nullif(bl.child, ''), 'Unnamed child'), '\s+', ' ', 'g'))) as child_key,
           coalesce(nullif(bl.child, ''), 'Unnamed child') as child_name, bl.timetable, upper(coalesce(bl.slot, '')) as slot,
           coalesce(ro.number::text, ro.order_id::text) as order_no
    from booking_lines bl
    join recon_orders ro on ro.org_id = bl.org_id and ro.site = bl.site and ro.order_id = bl.order_id
    where bl.org_id = o and bl.site = p_club and not bl.refunded and bl.day = d
      and coalesce(ro.status, '') not in ('cancelled', 'refunded', 'failed', 'trash', 'pending')),
  k as (
    select child_key, min(child_name) as name, string_agg(distinct timetable, ', ') as age_group,
           array_remove(array_agg(distinct nullif(slot, '')), null) as slots, array_agg(distinct order_no) as orders
    from b group by child_key)
  select coalesce(jsonb_agg(jsonb_build_object(
      'key', k.child_key, 'name', k.name, 'age_group', k.age_group,
      'session', case when cardinality(k.slots) > 1 then 'All day' when cardinality(k.slots) = 1 then k.slots[1] else 'Day' end,
      'arrived_at', a.arrived_at, 'departed_at', a.departed_at, 'absent', a.absent_at is not null and a.arrived_at is null,
      'dropped_off_by', a.dropped_off_by, 'collected_by', a.collected_by,
      'needs', sr.site is not null,
      'needs_note', nullif(split_part(trim(coalesce(sr.details, '')), E'\n', 1), ''))
      order by k.name), '[]')
    into r
    from k
    left join attendance a on a.org_id = o and a.club = p_club and a.day = d and a.child_key = k.child_key
    left join lateral (select s.site, s.details from send_requests s
                       where s.org_id = o and s.site = p_club and s.order_number = any(k.orders) and s.status <> 'not needed'
                       order by s.found_at desc limit 1) sr on true;
  return jsonb_build_object('day', d, 'children', r);
end $$;

create or replace function staff_mark_child(p_club text, p_key text, p_action text, p_who text, p_signature text, p_day date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o uuid := current_org_id(); d date; k record; a attendance;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only check children in at your own club'; end if;
  if p_action not in ('arrive', 'depart') then raise exception 'Unknown action'; end if;
  d := staff_scan_day(p_day);
  select * into k from staff_booked_on(p_club, d) b where b.child_key = p_key;
  if not found then raise exception 'That child isn''t booked on this day'; end if;
  select * into a from attendance where org_id = o and club = p_club and day = d and child_key = p_key;
  if p_action = 'arrive' then
    if a.arrived_at is not null then raise exception '% already arrived at %', k.child_name, to_char(a.arrived_at at time zone 'Europe/London', 'HH24:MI'); end if;
    insert into attendance (org_id, club, day, child_key, child_name, order_numbers, arrived_at, dropped_off_by, arrival_signature, absent_at, absent_note)
    values (o, p_club, d, p_key, k.child_name, k.orders, now(), nullif(trim(p_who), ''), p_signature, null, null)
    on conflict (club, day, child_key) do update set arrived_at = excluded.arrived_at, dropped_off_by = excluded.dropped_off_by,
      arrival_signature = excluded.arrival_signature, absent_at = null, absent_note = null, child_name = excluded.child_name,
      order_numbers = excluded.order_numbers;
  else
    if a.arrived_at is null then raise exception '% hasn''t been signed in yet', k.child_name; end if;
    if a.departed_at is not null then raise exception '% already went home at %', k.child_name, to_char(a.departed_at at time zone 'Europe/London', 'HH24:MI'); end if;
    update attendance set departed_at = now(), collected_by = nullif(trim(p_who), ''), departure_signature = p_signature where id = a.id;
  end if;
  return jsonb_build_object('name', k.child_name, 'action', p_action);
end $$;

revoke execute on function staff_register_list(text, date) from public, anon;
revoke execute on function staff_mark_child(text, text, text, text, text, date) from public, anon;
grant execute on function staff_register_list(text, date) to authenticated;
grant execute on function staff_mark_child(text, text, text, text, text, date) to authenticated;
