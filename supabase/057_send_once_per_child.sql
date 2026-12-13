-- Fun Fest Hub — migration 057: ask a parent for SEND details once per child, and keep the details with the child
-- Run once in Supabase (after 056): SQL Editor → New query → paste → Run. Safe to run again.
--  • When the SEND script finds a new "SEND Booking" for an order whose children (same parent email) have all been asked
--    before (emailed, or details received / not needed), send_orders() no longer has the parent emailed again: it records
--    the new order straight away with the status and details of the earlier request (same_as = that order number) and
--    tells the script it's done. A child not asked about before still means the parent is emailed.
--  • The admin pages copy details typed in on one order to the child's other orders (admin/send.js).
alter table send_requests add column if not exists same_as text;   -- the earlier order whose request covers these children

-- 'Sam Smith, Ann Smith' → {sam smith, ann smith}
create or replace function send_child_names(p text) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct lower(btrim(x))) filter (where btrim(x) <> ''), '{}') from unnest(string_to_array(coalesce(p, ''), ',')) x
$$;

create or replace function send_orders(p_key text, p_refs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := send_org_for_key(p_key); out jsonb := '[]'; r jsonb; v_site text; ord recon_orders; prev send_requests;
  kids text[]; asked text[]; v_done boolean;
begin
  if o is null then raise exception 'Unknown key'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_refs, '[]')) loop
    v_site := (select slug from clubs where org_id = o and active
      and (lower(label) = lower(r->>'club') or lower(name) = lower(r->>'club') or lower(name) like '%' || lower(r->>'club'))
      order by sort limit 1);
    ord := null; prev := null;
    if v_site is not null then
      select * into ord from recon_orders where org_id = o and recon_orders.site = v_site and number = r->>'number' limit 1;
    end if;
    v_done := exists (select 1 from send_requests q where q.org_id = o and q.site = v_site and q.order_number = r->>'number');
    if not v_done and ord.order_id is not null and coalesce(trim(ord.email), '') <> '' then
      kids := send_child_names(ord.children);
      -- every child on this order already asked about (any club of this franchisee, same parent email)?
      select coalesce(array_agg(distinct n), '{}') into asked
      from send_requests q, unnest(send_child_names(q.children)) n
      where q.org_id = o and lower(q.parent_email) = lower(trim(ord.email))
        and (q.emailed_at is not null or q.status in ('received', 'not needed'));
      if cardinality(kids) > 0 and kids <@ asked then
        select * into prev from send_requests q
        where q.org_id = o and lower(q.parent_email) = lower(trim(ord.email)) and send_child_names(q.children) && kids
          and (q.emailed_at is not null or q.status in ('received', 'not needed'))
        order by (q.details is not null) desc, q.updated_at desc limit 1;
        insert into send_requests (org_id, site, order_number, order_id, parent_name, parent_email, children, status, details, same_as)
        values (o, v_site, r->>'number', ord.order_id, ord.parent, lower(trim(ord.email)), ord.children, prev.status, prev.details, prev.order_number)
        on conflict (org_id, site, order_number) do nothing;
        v_done := true;
      end if;
    end if;
    out := out || jsonb_build_array(jsonb_build_object('club', r->>'club', 'number', r->>'number', 'site', v_site,
      'found', ord.order_id is not null, 'order_id', ord.order_id, 'parent', ord.parent, 'email', ord.email, 'children', ord.children,
      'done', v_done));
  end loop;
  return out;
end $$;


-- The staff register's SEND flag (migration 051) also finds the child's SEND details from another order of theirs
-- (same parent email and child name), not only from the orders booked that day.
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
