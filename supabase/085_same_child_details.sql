-- Fun Fest Hub — migration 085: a child added twice on the booking site keeps one set of details
-- Run once in Supabase (after 084): SQL Editor → New query → paste → Run. Safe to run again.
-- A parent who types their child in again on the booking site gives them a second id there, whose child_details
-- (date of birth, medical and SEND notes, keyed by that id) would start empty: the registers wouldn't show an allergy.
-- Same child = same club, same name and the same parent's email (as sameChild() in shared/samechild.js).
-- 1. When a booking comes in for an id with no notes of its own, the child's details are copied from their other ids.
-- 2. When details are saved on one id, the others follow, unless they hold a different note (that is never overwritten).
-- Neither can stop a booking or a save: a problem here is only a warning in the database log.

create or replace function child_name_norm(p text) returns text
language sql immutable parallel safe as $$ select lower(regexp_replace(btrim(p), '\s+', ' ', 'g')) $$;

create index if not exists booking_lines_child_name_idx on booking_lines (site, public.child_name_norm(child));
create index if not exists booking_lines_child_id_idx on booking_lines (site, child_id);

-- The child's other ids at the club
create or replace function same_child_keys(p_org uuid, p_club text, p_key text) returns setof text
language sql stable security definer set search_path = public as $$
  select distinct b2.child_id
    from (select distinct child_name_norm(b.child) as nm, lower(btrim(o.email)) as em
            from booking_lines b join recon_orders o on o.org_id = b.org_id and o.site = b.site and o.order_id = b.order_id
           where b.org_id = p_org and b.site = p_club and b.child_id = p_key and btrim(coalesce(b.child, '')) <> '' and btrim(coalesce(o.email, '')) <> '') me
    join booking_lines b2 on b2.org_id = p_org and b2.site = p_club and child_name_norm(b2.child) = me.nm
    join recon_orders o2 on o2.org_id = b2.org_id and o2.site = b2.site and o2.order_id = b2.order_id and lower(btrim(o2.email)) = me.em
   where b2.child_id is not null and b2.child_id <> p_key
$$;
revoke all on function same_child_keys(uuid, text, text) from public, anon, authenticated;

-- 1. A booking line for an id with no notes of its own
create or replace function booking_line_child_details() returns trigger
language plpgsql security definer set search_path = public as $$
declare d record;
begin
  if new.child_id is null or new.child is null then return null; end if;
  -- once per child per order (an order has a line for every session): the lowest line does it
  if exists (select 1 from booking_lines where site = new.site and order_id = new.order_id and child_id = new.child_id and line_id < new.line_id) then return null; end if;
  -- already has its own (or had notes that someone cleared)
  if exists (select 1 from child_details where org_id = new.org_id and club = new.site and child_key = new.child_id
              and (notes_updated_at is not null or medical_notes is not null or send_notes is not null)) then return null; end if;
  begin
    select (array_agg(c.date_of_birth order by c.updated_at desc) filter (where c.date_of_birth is not null))[1] as dob,
           string_agg(distinct nullif(btrim(c.medical_notes), ''), E'\n') as med,
           (array_agg(c.medical_source order by c.updated_at desc) filter (where nullif(btrim(c.medical_notes), '') is not null))[1] as med_src,
           string_agg(distinct nullif(btrim(c.send_notes), ''), E'\n') as snd,
           (array_agg(c.send_source order by c.updated_at desc) filter (where nullif(btrim(c.send_notes), '') is not null))[1] as snd_src
      into d
      from child_details c
     where c.org_id = new.org_id and c.club = new.site and c.child_key in (select same_child_keys(new.org_id, new.site, new.child_id));
    if d.dob is null and d.med is null and d.snd is null then return null; end if;
    insert into child_details (org_id, club, child_key, child_name, date_of_birth, medical_notes, medical_source, send_notes, send_source, notes_updated_at, updated_at, updated_by)
    values (new.org_id, new.site, new.child_id, new.child, d.dob, d.med, d.med_src, d.snd, d.snd_src,
            case when d.med is not null or d.snd is not null then now() end, now(), 'copied: added again on the booking site')
    on conflict (org_id, club, child_key) do update set
      date_of_birth = coalesce(child_details.date_of_birth, excluded.date_of_birth),
      medical_notes = excluded.medical_notes, medical_source = excluded.medical_source,
      send_notes = excluded.send_notes, send_source = excluded.send_source,
      notes_updated_at = excluded.notes_updated_at, updated_at = now(), updated_by = excluded.updated_by
    where child_details.date_of_birth is null or excluded.medical_notes is not null or excluded.send_notes is not null;
  exception when others then raise warning 'booking_line_child_details: %', sqlerrm; end;
  return null;
end $$;
revoke all on function booking_line_child_details() from public, anon, authenticated;
drop trigger if exists booking_line_child_details on booking_lines;
create trigger booking_line_child_details after insert on booking_lines
  for each row execute function booking_line_child_details();

-- 2. Details saved on one id: the others follow where they were empty or the same as before
create or replace function child_details_same_child() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text; o child_details; was_med text; was_snd text; was_dob date;
begin
  if pg_trigger_depth() > 1 then return null; end if;   -- the copies themselves
  if tg_op = 'UPDATE' then
    was_med := nullif(btrim(old.medical_notes), ''); was_snd := nullif(btrim(old.send_notes), ''); was_dob := old.date_of_birth;
    if was_med is not distinct from nullif(btrim(new.medical_notes), '') and was_snd is not distinct from nullif(btrim(new.send_notes), '')
       and was_dob is not distinct from new.date_of_birth then return null; end if;
  end if;
  begin
    for k in select same_child_keys(new.org_id, new.club, new.child_key) loop
      insert into child_details (org_id, club, child_key, child_name, updated_by)
      values (new.org_id, new.club, k, new.child_name, new.updated_by) on conflict (org_id, club, child_key) do nothing;
      select * into o from child_details where org_id = new.org_id and club = new.club and child_key = k for update;
      update child_details set
        medical_notes  = case when nullif(btrim(o.medical_notes), '') is null or btrim(o.medical_notes) = was_med then new.medical_notes else o.medical_notes end,
        medical_source = case when nullif(btrim(o.medical_notes), '') is null or btrim(o.medical_notes) = was_med then new.medical_source else o.medical_source end,
        send_notes     = case when nullif(btrim(o.send_notes), '') is null or btrim(o.send_notes) = was_snd then new.send_notes else o.send_notes end,
        send_source    = case when nullif(btrim(o.send_notes), '') is null or btrim(o.send_notes) = was_snd then new.send_source else o.send_source end,
        date_of_birth  = case when o.date_of_birth is null or o.date_of_birth = was_dob then new.date_of_birth else o.date_of_birth end,
        notes_updated_at = coalesce(new.notes_updated_at, o.notes_updated_at), updated_at = now(), updated_by = new.updated_by
      where id = o.id;
    end loop;
  exception when others then raise warning 'child_details_same_child: %', sqlerrm; end;
  return null;
end $$;
revoke all on function child_details_same_child() from public, anon, authenticated;
drop trigger if exists child_details_same_child on child_details;
create trigger child_details_same_child after insert or update on child_details
  for each row execute function child_details_same_child();
