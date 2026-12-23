-- 077: the staff app register also returns each child's comments for the day (migration 076), so they are shown
-- at checkout. Same as migration 074 plus 'comments'.

create or replace function staff_register_list(p_club text, p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o uuid := current_org_id(); d date; r jsonb;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only see the register of your own club'; end if;
  d := staff_scan_day(p_day);
  with b as (
    select coalesce(nullif(bl.child_id, ''), lower(regexp_replace(coalesce(nullif(bl.child, ''), 'Unnamed child'), '\s+', ' ', 'g'))) as child_key,
           coalesce(nullif(bl.child, ''), 'Unnamed child') as child_name, bl.timetable, upper(coalesce(bl.slot, '')) as slot,
           coalesce(ro.number::text, ro.order_id::text) as order_no, lower(trim(ro.email)) as email
    from booking_lines bl
    join recon_orders ro on ro.org_id = bl.org_id and ro.site = bl.site and ro.order_id = bl.order_id
    where bl.org_id = o and bl.site = p_club and not bl.refunded and bl.day = d
      and coalesce(ro.status, '') not in ('cancelled', 'refunded', 'failed', 'trash', 'pending')),
  k as (
    select child_key, min(child_name) as name, string_agg(distinct timetable, ', ') as age_group,
           array_remove(array_agg(distinct nullif(slot, '')), null) as slots, array_agg(distinct order_no) as orders, min(email) as email
    from b group by child_key)
  select coalesce(jsonb_agg(jsonb_build_object(
      'key', k.child_key, 'name', k.name, 'age_group', k.age_group, 'orders', to_jsonb(k.orders),
      'session', case when cardinality(k.slots) > 1 then 'All day' when cardinality(k.slots) = 1 then k.slots[1] else 'Day' end,
      'arrived_at', a.arrived_at, 'departed_at', a.departed_at, 'absent', a.absent_at is not null and a.arrived_at is null,
      'dropped_off_by', a.dropped_off_by, 'collected_by', a.collected_by,
      'out_at', a.out_at, 'out_reason', a.out_reason, 'out_by', a.out_by, 'outs', coalesce(a.outs, '[]'::jsonb),
      'comments', coalesce(a.comments, '[]'::jsonb),
      'medicine', a.medicine, 'medicine_in_at', a.medicine_in_at, 'medicine_returned_at', a.medicine_returned_at,
      'medical', nullif(split_part(trim(coalesce(cd.medical_notes, '')), E'\n', 1), ''),
      'needs', sr.site is not null or nullif(trim(coalesce(cd.send_notes, '')), '') is not null,
      'needs_note', nullif(split_part(trim(coalesce(sr.details, cd.send_notes, '')), E'\n', 1), ''))
      order by k.name), '[]')
    into r
    from k
    left join attendance a on a.org_id = o and a.club = p_club and a.day = d and a.child_key = k.child_key
    left join child_details cd on cd.org_id = o and cd.club = p_club and cd.child_key = k.child_key
    left join lateral (select s.site, s.details from send_requests s
                       where s.org_id = o and s.status <> 'not needed'
                         and ((s.site = p_club and s.order_number = any(k.orders))
                              or (k.email <> '' and lower(s.parent_email) = k.email and lower(k.name) = any(send_child_names(s.children))))
                       order by (s.site = p_club and s.order_number = any(k.orders)) desc, (s.details is not null) desc, s.found_at desc limit 1) sr on true;
  return jsonb_build_object('day', d, 'children', r);
end $$;
