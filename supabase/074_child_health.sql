-- Fun Fest Hub — migration 074: children's SEND and medical details, and medicine handed in at drop-off
-- Run once in Supabase (after 073): SQL Editor → New query → paste → Run. Safe to run again.
-- * child_details gets send_notes / medical_notes (and where each came from: 'head office', 'email', 'admin').
-- * attendance gets medicine (what was handed in and where it's kept), medicine_in_at / _in_by, and
--   medicine_returned_at / _returned_to: at collection the app reminds staff to give it back.
-- * The register history logs 'medicine handed in' / 'medicine returned'.
-- * Staff app: staff_child_medicine (hand in / give back), staff_medicine_due (what to give back at collection),
--   and staff_register_list returns the medicine fields and the first line of the medical notes.

alter table child_details add column if not exists send_notes text;
alter table child_details add column if not exists medical_notes text;
alter table child_details add column if not exists send_source text;
alter table child_details add column if not exists medical_source text;
alter table child_details add column if not exists notes_updated_at timestamptz;

alter table attendance add column if not exists medicine text;
alter table attendance add column if not exists medicine_in_at timestamptz;
alter table attendance add column if not exists medicine_in_by text;
alter table attendance add column if not exists medicine_returned_at timestamptz;
alter table attendance add column if not exists medicine_returned_to text;

-- history: same as migration 071, plus the medicine steps
create or replace function attendance_log_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare me uuid := current_staff_id(); who text;
  o attendance := case when tg_op = 'UPDATE' then old else null end;
begin
  select name into who from staff where id = me;
  -- arrived
  if new.arrived_at is not null and o.arrived_at is null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'arrived', nullif(trim(coalesce(new.dropped_off_by, '')), ''), me, who);
  elsif new.arrived_at is null and o.arrived_at is not null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'undo arrived', me, who);
  end if;
  -- departed (collected)
  if new.departed_at is not null and o.departed_at is null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'departed', nullif(trim(coalesce(new.collected_by, '')), ''), me, who);
  elsif new.departed_at is null and o.departed_at is not null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'undo departed', me, who);
  end if;
  -- absent
  if new.absent_at is not null and o.absent_at is null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'absent', nullif(trim(coalesce(new.absent_note, '')), ''), me, who);
  elsif new.absent_at is null and o.absent_at is not null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'not absent', me, who);
  elsif new.absent_at is not null and new.absent_note is distinct from o.absent_note then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'absent note', nullif(trim(coalesce(new.absent_note, '')), ''), me, who);
  end if;
  -- temporarily signed out (e.g. a doctor's appointment) and back again (migration 071)
  if new.out_at is not null and o.out_at is null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'out for now',
      nullif(concat_ws(' · ', nullif(trim(coalesce(new.out_reason, '')), ''), case when nullif(trim(coalesce(new.out_by, '')), '') is not null then 'with ' || trim(new.out_by) end), ''), me, who);
  elsif new.out_at is null and o.out_at is not null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'back',
      nullif(trim(coalesce(new.outs -> -1 ->> 'back_by', '')), ''), me, who);
  end if;
  -- medicine handed in at drop-off / given back at collection (migration 074)
  if new.medicine_in_at is not null and o.medicine_in_at is null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'medicine handed in', new.medicine, me, who);
  end if;
  if new.medicine_returned_at is not null and o.medicine_returned_at is null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'medicine returned',
      nullif(concat_ws(' · ', new.medicine, case when nullif(trim(coalesce(new.medicine_returned_to, '')), '') is not null then 'to ' || trim(new.medicine_returned_to) end), ''), me, who);
  end if;
  return new;
end $$;

-- staff app register: same as migration 072, plus medicine and medical notes (child_details)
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

-- staff app: medicine handed in at drop-off ('in', with what it is and where it's kept) or given back ('returned')
create or replace function staff_child_medicine(p_club text, p_keys text[], p_action text, p_details text, p_who text, p_day date default null)
returns int language plpgsql security definer set search_path = public as $$
declare o uuid := current_org_id(); d date; n int;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only check children in at your own club'; end if;
  if p_action not in ('in', 'returned') then raise exception 'Unknown action'; end if;
  d := staff_scan_day(p_day);
  if p_action = 'in' then
    if nullif(trim(coalesce(p_details, '')), '') is null then raise exception 'Please say what medicine was handed in and where it is kept'; end if;
    update attendance set medicine = trim(p_details), medicine_in_at = now(), medicine_in_by = nullif(trim(coalesce(p_who, '')), ''),
      medicine_returned_at = null, medicine_returned_to = null
    where org_id = o and club = p_club and day = d and child_key = any(p_keys) and arrived_at is not null;
  else
    update attendance set medicine_returned_at = now(), medicine_returned_to = nullif(trim(coalesce(p_who, '')), '')
    where org_id = o and club = p_club and day = d and child_key = any(p_keys) and medicine_in_at is not null and medicine_returned_at is null;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function staff_child_medicine(text, text[], text, text, text, date) from public, anon;
grant execute on function staff_child_medicine(text, text[], text, text, text, date) to authenticated;

-- staff app, at collection: medicine handed in today for these children and not given back yet
create or replace function staff_medicine_due(p_club text, p_keys text[], p_day date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o uuid := current_org_id(); d date;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only check children in at your own club'; end if;
  d := staff_scan_day(p_day);
  return coalesce((select jsonb_agg(jsonb_build_object('key', child_key, 'name', child_name, 'medicine', medicine) order by child_name)
    from attendance where org_id = o and club = p_club and day = d and child_key = any(p_keys)
      and medicine_in_at is not null and medicine_returned_at is null), '[]'::jsonb);
end $$;
revoke execute on function staff_medicine_due(text, text[], date) from public, anon;
grant execute on function staff_medicine_due(text, text[], date) to authenticated;
