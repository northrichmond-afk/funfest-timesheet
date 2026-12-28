-- 100: key people chosen while planning the rota, one per age group and day. Safe to run again.
--  • key_people_plan: club + day + age group (the label on Setup › Staff rules) → member of staff (name kept if they go)
--  • age_group_label(org, timetable): same as ageGroup() in shared/bookings.js
--  • a child's own key person on the register comes first, else the rota's for their age group; signing a child in
--    writes it on the register (attendance_touch), so changing the rota later doesn't change the day's record
--  • staff_register_list: same as migration 099, with the rota's key person too

create table if not exists key_people_plan (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  club text not null,
  day date not null,
  age_group text not null,
  staff_id uuid references staff(id) on delete set null,
  staff_name text not null,
  updated_at timestamptz not null default now(),
  unique (org_id, club, day, age_group)
);
alter table key_people_plan enable row level security;
drop policy if exists key_people_plan_admin on key_people_plan;
create policy key_people_plan_admin on key_people_plan for all to authenticated using ((select is_admin())) with check ((select is_admin()));
drop policy if exists key_people_plan_org on key_people_plan;
create policy key_people_plan_org on key_people_plan as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on key_people_plan from anon;

create or replace function club_key_people_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from key_people_plan where org_id = old.org_id and club = old.slug;
  return null;
end $$;
revoke all on function club_key_people_delete() from public, anon, authenticated;
drop trigger if exists club_key_people_delete on clubs;
create trigger club_key_people_delete after delete on clubs for each row execute function club_key_people_delete();

create or replace function age_group_label(p_org uuid, p_timetable text) returns text
language plpgsql stable security definer set search_path = public as $$
declare g jsonb; t text := regexp_replace(translate(lower(coalesce(p_timetable, '')), '–—', '--'), '\s+', '', 'g'); s text; i int := 0; n int;
begin
  select jsonb_agg(x order by ord) into g from orgs, jsonb_array_elements(case jsonb_typeof(details -> 'ageGroups') when 'array' then details -> 'ageGroups' else '[]' end) with ordinality as e(x, ord)
    where id = p_org and trim(coalesce(x ->> 'label', '')) <> '';
  g := coalesce(g, '[{"label":"3-4","starts":"3-4"},{"label":"5-7","starts":"5-7"},{"label":"8-12"}]'::jsonb);
  n := jsonb_array_length(g);
  while i < n - 1 loop
    foreach s in array string_to_array(regexp_replace(translate(lower(coalesce(g -> i ->> 'starts', '')), '–—', '--'), '\s+', '', 'g'), ',') loop
      if s <> '' and left(t, length(s)) = s then return trim(g -> i ->> 'label'); end if;
    end loop;
    i := i + 1;
  end loop;
  return trim(g -> (n - 1) ->> 'label');
end $$;
revoke all on function age_group_label(uuid, text) from public, anon, authenticated;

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
  -- signed in with nobody chosen for them: the rota's key person for their age group is kept on the register from now on
  if new.arrived_at is not null and o.arrived_at is null and new.key_person is null then
    select p.staff_name, p.staff_id into new.key_person, new.key_person_id from key_people_plan p
      where p.org_id = new.org_id and p.club = new.club and p.day = new.day
        and p.age_group = age_group_label(new.org_id, (select string_agg(distinct bl.timetable, ', ') from booking_lines bl
          where bl.org_id = new.org_id and bl.site = new.club and bl.day = new.day and not bl.refunded
            and coalesce(nullif(bl.child_id, ''), lower(regexp_replace(coalesce(nullif(bl.child, ''), 'Unnamed child'), '\s+', ' ', 'g'))) = new.child_key));
  end if;
  new.updated_at := now();
  return new;
end $$;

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
      'key_person', coalesce(a.key_person, (select p.staff_name from key_people_plan p where p.org_id = o and p.club = p_club and p.day = d and p.age_group = age_group_label(o, k.age_group))),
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
