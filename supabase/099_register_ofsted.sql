-- 099: the register shows what Ofsted (EYFS) asks for: each child's key person, calls made about a child who hasn't
-- arrived, and a way to put a wrong arrival / leaving time right with a reason. Safe to run again.
--  • attendance.key_person / key_person_id: the child's key person that day (name kept even if the staff record goes)
--  • attendance.absence_calls: [{at, by, who, outcome, note}], newest last; each one is written to the history
--  • attendance.time_fixes: [{at, by, what, from, to, reason}], only written by attendance_fix_time()
--  • attendance_log_write: same as migration 076, plus these
--  • staff_register_list: same as migration 077, plus key_person

alter table attendance add column if not exists key_person text;
alter table attendance add column if not exists key_person_id uuid references staff(id) on delete set null;
alter table attendance add column if not exists absence_calls jsonb not null default '[]'::jsonb;
alter table attendance add column if not exists time_fixes jsonb not null default '[]'::jsonb;
create index if not exists attendance_key_person on attendance (org_id, club, day) where key_person is not null;

-- who signed a child in / out is set when it happens, and stays when the time is put right; an undo clears its corrections
create or replace function attendance_touch() returns trigger
language plpgsql security definer set search_path = public as $$
declare o attendance := case when tg_op = 'UPDATE' then old else null end;
begin
  if new.arrived_at is not null and o.arrived_at is null then new.arrived_by := current_staff_id(); end if;
  if new.departed_at is not null and o.departed_at is null then new.departed_by := current_staff_id(); end if;
  if new.arrived_at is null then new.arrived_by := null; end if;
  if new.departed_at is null then new.departed_by := null; end if;
  if current_setting('ff.fix_time', true) is distinct from '1' then new.time_fixes := coalesce(o.time_fixes, '[]'::jsonb); end if;
  if new.arrived_at is null then new.time_fixes := '[]'::jsonb;
  elsif new.departed_at is null then
    new.time_fixes := coalesce((select jsonb_agg(x order by i) from jsonb_array_elements(new.time_fixes) with ordinality as t(x, i) where x ->> 'what' <> 'departed'), '[]'::jsonb);
  end if;
  new.updated_at := now();
  return new;
end $$;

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
  -- a time put right (migration 099): old and new time, and the reason
  if new.arrived_at is not null and o.arrived_at is not null and new.arrived_at <> o.arrived_at then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'arrival time corrected',
      concat_ws(' · ', to_char(o.arrived_at at time zone 'Europe/London', 'DD Mon HH24:MI') || ' → ' || to_char(new.arrived_at at time zone 'Europe/London', 'DD Mon HH24:MI'),
        nullif(current_setting('ff.fix_reason', true), '')), me, who);
  end if;
  if new.departed_at is not null and o.departed_at is not null and new.departed_at <> o.departed_at then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'leaving time corrected',
      concat_ws(' · ', to_char(o.departed_at at time zone 'Europe/London', 'DD Mon HH24:MI') || ' → ' || to_char(new.departed_at at time zone 'Europe/London', 'DD Mon HH24:MI'),
        nullif(current_setting('ff.fix_reason', true), '')), me, who);
  end if;
  -- key person changed or taken off (the first choice is on the register itself)
  if o.key_person is not null and new.key_person is distinct from o.key_person then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'key person changed', o.key_person || ' → ' || coalesce(new.key_person, 'nobody'), me, who);
  end if;
  -- calls about a child who hasn't arrived: one history line per new call
  if jsonb_array_length(coalesce(new.absence_calls, '[]'::jsonb)) > jsonb_array_length(coalesce(o.absence_calls, '[]'::jsonb)) then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    select new.org_id, new.club, new.day, new.child_key, new.child_name, 'absence call',
      concat_ws(' · ', nullif(c ->> 'who', ''), nullif(c ->> 'outcome', ''), nullif(c ->> 'note', '')), me, who
    from jsonb_array_elements(new.absence_calls) with ordinality as x(c, i)
    where x.i > jsonb_array_length(coalesce(o.absence_calls, '[]'::jsonb));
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
  -- comments added on the register (migration 076): one history line per new comment
  if jsonb_array_length(coalesce(new.comments, '[]'::jsonb)) > jsonb_array_length(coalesce(o.comments, '[]'::jsonb)) then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    select new.org_id, new.club, new.day, new.child_key, new.child_name, 'comment', c ->> 'text', me, who
    from jsonb_array_elements(new.comments) with ordinality as x(c, i)
    where x.i > jsonb_array_length(coalesce(o.comments, '[]'::jsonb));
  end if;
  return new;
end $$;

-- Put an arrival or leaving time right (admins; a reason is needed). The time is on the register's own day, London time.
create or replace function attendance_fix_time(p_club text, p_day date, p_key text, p_what text, p_time text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := current_org_id(); a attendance; t timestamptz; was timestamptz; who text; why text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if not coalesce(is_admin(), false) then raise exception 'Only an admin can correct a time'; end if;
  if p_what not in ('arrived', 'departed') then raise exception 'Unknown time'; end if;
  if why is null then raise exception 'Please give a reason'; end if;
  if coalesce(p_time, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Enter a time, e.g. 08:55'; end if;
  select * into a from attendance where org_id = o and club = p_club and day = p_day and child_key = p_key for update;
  was := case p_what when 'arrived' then a.arrived_at else a.departed_at end;
  if a.id is null or was is null then raise exception 'There is no % time to correct', case p_what when 'arrived' then 'arrival' else 'leaving' end; end if;
  t := (p_day + p_time::time) at time zone 'Europe/London';
  if t > now() then raise exception 'That time hasn''t happened yet'; end if;
  if p_what = 'arrived' and a.departed_at is not null and t > a.departed_at then raise exception 'The arrival must be before the leaving time'; end if;
  if p_what = 'departed' and t < a.arrived_at then raise exception 'The leaving time must be after the arrival'; end if;
  select name into who from staff where id = current_staff_id();
  perform set_config('ff.fix_reason', left(why, 300), true);
  perform set_config('ff.fix_time', '1', true);
  update attendance set
    arrived_at = case when p_what = 'arrived' then t else arrived_at end,
    departed_at = case when p_what = 'departed' then t else departed_at end,
    time_fixes = time_fixes || jsonb_build_array(jsonb_build_object('at', now(), 'by', who, 'what', p_what, 'from', was, 'to', t, 'reason', left(why, 300)))
    where id = a.id;
  perform set_config('ff.fix_reason', '', true);
  perform set_config('ff.fix_time', '', true);
  return jsonb_build_object('ok', true, 'from', was, 'to', t);
end $$;
revoke all on function attendance_fix_time(text, date, text, text, text, text) from public, anon;
grant execute on function attendance_fix_time(text, date, text, text, text, text) to authenticated;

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
      'key_person', a.key_person,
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
