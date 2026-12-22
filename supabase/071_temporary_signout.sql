-- Fun Fest Hub — migration 071: sign a child out for a while and back in (e.g. a doctor's appointment)
-- Run once in Supabase (after 069 / 070): SQL Editor → New query → paste → Run. Safe to run again.
-- attendance.out_at / out_reason / out_by / out_signature: the child is out for now (taken by out_by).
-- When they come back the trip moves into attendance.outs [{out_at, back_at, reason, out_by, back_by}] and out_at is
-- cleared. Both steps are written to the register's history (attendance_log: 'out for now', 'back').

alter table attendance add column if not exists out_at timestamptz;
alter table attendance add column if not exists out_reason text;
alter table attendance add column if not exists out_by text;
alter table attendance add column if not exists out_signature text;
alter table attendance add column if not exists outs jsonb not null default '[]';

-- history: same as migration 042, plus the out / back steps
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
  return new;
end $$;


-- staff app register: the same list as migration 057, with the out-for-now fields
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
      'key', k.child_key, 'name', k.name, 'age_group', k.age_group,
      'session', case when cardinality(k.slots) > 1 then 'All day' when cardinality(k.slots) = 1 then k.slots[1] else 'Day' end,
      'arrived_at', a.arrived_at, 'departed_at', a.departed_at, 'absent', a.absent_at is not null and a.arrived_at is null,
      'dropped_off_by', a.dropped_off_by, 'collected_by', a.collected_by,
      'out_at', a.out_at, 'out_reason', a.out_reason, 'out_by', a.out_by, 'outs', coalesce(a.outs, '[]'::jsonb),
      'needs', sr.site is not null,
      'needs_note', nullif(split_part(trim(coalesce(sr.details, '')), E'\n', 1), ''))
      order by k.name), '[]')
    into r
    from k
    left join attendance a on a.org_id = o and a.club = p_club and a.day = d and a.child_key = k.child_key
    left join lateral (select s.site, s.details from send_requests s
                       where s.org_id = o and s.status <> 'not needed'
                         and ((s.site = p_club and s.order_number = any(k.orders))
                              or (k.email <> '' and lower(s.parent_email) = k.email and lower(k.name) = any(send_child_names(s.children))))
                       order by (s.site = p_club and s.order_number = any(k.orders)) desc, (s.details is not null) desc, s.found_at desc limit 1) sr on true;
  return jsonb_build_object('day', d, 'children', r);
end $$;

-- staff app: sign a child out for now ('out', with who is taking them and why) or back in ('back')
create or replace function staff_out_child(p_club text, p_key text, p_action text, p_who text, p_reason text, p_signature text, p_day date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o uuid := current_org_id(); d date; a attendance;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only check children in at your own club'; end if;
  if p_action not in ('out', 'back') then raise exception 'Unknown action'; end if;
  d := staff_scan_day(p_day);
  select * into a from attendance where org_id = o and club = p_club and day = d and child_key = p_key;
  if not found or a.arrived_at is null then raise exception 'That child hasn''t been signed in yet'; end if;
  if a.departed_at is not null then raise exception '% has already gone home', a.child_name; end if;
  if p_action = 'out' then
    if a.out_at is not null then raise exception '% is already signed out for now', a.child_name; end if;
    update attendance set out_at = now(), out_reason = nullif(trim(coalesce(p_reason, '')), ''), out_by = nullif(trim(coalesce(p_who, '')), ''),
      out_signature = p_signature where id = a.id;
  else
    if a.out_at is null then raise exception '% isn''t signed out', a.child_name; end if;
    update attendance set outs = coalesce(outs, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
        'out_at', a.out_at, 'back_at', now(), 'reason', a.out_reason, 'out_by', a.out_by, 'back_by', nullif(trim(coalesce(p_who, '')), ''),
        'out_signature', a.out_signature, 'back_signature', p_signature)),
      out_at = null, out_reason = null, out_by = null, out_signature = null where id = a.id;
  end if;
  return jsonb_build_object('name', a.child_name, 'action', p_action);
end $$;
revoke execute on function staff_out_child(text, text, text, text, text, text, date) from public, anon;
grant execute on function staff_out_child(text, text, text, text, text, text, date) to authenticated;
