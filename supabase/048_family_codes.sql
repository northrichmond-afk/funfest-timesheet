-- Fun Fest Hub — migration 048: one check-in QR code per family (parent) instead of per child
-- Run once in Supabase (after 047): SQL Editor → New query → paste → Run. Safe to run again.
-- child_codes now holds one code per family per club: family_key = the parent's booking email in lower case
-- ("order:<number>" when a booking has no email). Scanning it shows every child of that family booked today, to sign
-- in or out together. Codes already made keep working: the first (or emailed) code of each family is kept.

alter table child_codes add column if not exists family_key text;
alter table child_codes add column if not exists parent_name text;
update child_codes set family_key = coalesce(nullif(lower(trim(parent_email)), ''), 'child:' || child_key) where family_key is null;
-- one code per family: keep the emailed one, else the oldest
delete from child_codes c using child_codes d
 where c.org_id = d.org_id and c.club = d.club and c.family_key = d.family_key and c.id <> d.id
   and (coalesce(d.sent_at, 'infinity') < coalesce(c.sent_at, 'infinity')
        or (coalesce(d.sent_at, 'infinity') = coalesce(c.sent_at, 'infinity') and (d.created_at, d.id) < (c.created_at, c.id)));
alter table child_codes alter column family_key set not null;
alter table child_codes alter column child_key drop not null;
alter table child_codes alter column child_name drop not null;
alter table child_codes drop constraint if exists child_codes_org_id_club_child_key_key;
create unique index if not exists child_codes_family on child_codes (org_id, club, family_key);

-- children booked at a club today, with their family key (as the admin register works it out)
drop function if exists staff_booked_today(text);
create or replace function staff_booked_today(p_club text)
returns table (child_key text, child_name text, orders text, parent text, family_key text)
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(bl.child_id, ''), lower(regexp_replace(coalesce(nullif(bl.child, ''), 'Unnamed child'), '\s+', ' ', 'g'))),
         min(coalesce(nullif(bl.child, ''), 'Unnamed child')),
         string_agg(distinct coalesce(ro.number::text, ro.order_id::text), ', '),
         min(ro.parent),
         min(coalesce(nullif(lower(trim(ro.email)), ''), 'order:' || coalesce(ro.number::text, ro.order_id::text)))
  from booking_lines bl
  join recon_orders ro on ro.org_id = bl.org_id and ro.site = bl.site and ro.order_id = bl.order_id
  where bl.org_id = current_org_id() and bl.site = p_club and not bl.refunded
    and bl.day = (now() at time zone 'Europe/London')::date
    and coalesce(ro.status, '') not in ('cancelled', 'refunded', 'failed', 'trash', 'pending')
  group by 1
$$;
revoke execute on function staff_booked_today(text) from public, anon, authenticated;

-- the family's children booked today (or the one child of an old per-child code)
create or replace function staff_scan_family(p_club text, c child_codes)
returns table (child_key text, child_name text, orders text, parent text, family_key text)
language sql stable security definer set search_path = public as $$
  select * from staff_booked_today(p_club) b
  where (c.family_key like 'child:%' and b.child_key = substr(c.family_key, 7)) or b.family_key = c.family_key
$$;
revoke execute on function staff_scan_family(text, child_codes) from public, anon, authenticated;

create or replace function staff_scan_lookup(p_club text, p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Europe/London')::date; c child_codes; kids jsonb;
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only check children in at your own club'; end if;
  select * into c from child_codes where org_id = current_org_id() and club = p_club and code = upper(trim(p_code));
  if not found then return jsonb_build_object('status', 'unknown'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('key', f.child_key, 'name', f.child_name,
           'arrived_at', a.arrived_at, 'departed_at', a.departed_at, 'absent', a.absent_at is not null and a.arrived_at is null)
           order by f.child_name), '[]')
    into kids
    from staff_scan_family(p_club, c) f
    left join attendance a on a.org_id = current_org_id() and a.club = p_club and a.day = d and a.child_key = f.child_key;
  if jsonb_array_length(kids) = 0 then
    return jsonb_build_object('status', 'not_booked', 'name', coalesce(c.parent_name, c.child_name, 'This family'));
  end if;
  return jsonb_build_object('status', 'ok', 'parent', (select min(parent) from staff_scan_family(p_club, c)), 'children', kids);
end $$;

drop function if exists staff_scan_mark(text, text, text, text, text);
create or replace function staff_scan_mark(p_club text, p_code text, p_action text, p_keys text[], p_who text, p_signature text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o uuid := current_org_id(); d date := (now() at time zone 'Europe/London')::date; c child_codes; k record; a attendance;
  done text[] := '{}';
begin
  if not staff_scan_club_ok(p_club) then raise exception 'You can only check children in at your own club'; end if;
  if p_action not in ('arrive', 'depart') then raise exception 'Unknown action'; end if;
  select * into c from child_codes where org_id = o and club = p_club and code = upper(trim(p_code));
  if not found then raise exception 'Code not recognised'; end if;
  for k in select * from staff_scan_family(p_club, c) f where f.child_key = any(p_keys) loop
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
revoke execute on function staff_scan_mark(text, text, text, text[], text, text) from public, anon;
grant execute on function staff_scan_lookup(text, text) to authenticated;
grant execute on function staff_scan_mark(text, text, text, text[], text, text) to authenticated;
