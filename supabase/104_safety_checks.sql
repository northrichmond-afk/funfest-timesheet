-- Fun Fest Hub — migration 104: daily safety checks
-- Run once in Supabase (after 103): SQL Editor → New query → paste → Run. Safe to run again.
--  • safety_checks: one row per checklist done (opening, closing, first aid box, fire drill, …) with the questions as
--    they were asked, the answers, who did it, their signature and when. Admins of the business read them
--    (Dashboard › Safety checks). Rows are only written by the functions below: a check can't be changed or deleted,
--    only marked as a mistake (with the reason), and each problem found is ticked off with what was done about it.
--  • The checklists themselves are in orgs.details.safetyChecks (shared/safety.js has the ones a business starts with).
--  • Staff app › Today: people on shift at the club whose role has the 'safety' tick (Setup › Roles and permissions).
--  • New feature 'safety' (Franchisees › Features per club), on for every club to start with.

-- First run only: switch the feature on for clubs with a list, and tick it for play leaders, managers and deputies
-- (roles with no ticks saved can use everything already)
do $$
declare r text;
begin
  if to_regclass('public.safety_checks') is not null then return; end if;
  perform set_config('ff.club_features', 'on', true);
  update clubs set features = array_append(features, 'safety') where features is not null and not 'safety' = any(features);
  perform set_config('ff.club_features', 'off', true);
  foreach r in array array['play_leader', 'manager', 'deputy'] loop
    update orgs set details = jsonb_set(details, array['permissions', r], (details -> 'permissions' -> r) || '["safety"]'::jsonb)
      where jsonb_typeof(details -> 'permissions' -> r) = 'array' and not (details -> 'permissions' -> r) ? 'safety';
  end loop;
end $$;

create table if not exists safety_checks (
  id uuid primary key,                     -- made by the browser, so a second tap can't save it twice
  org_id uuid not null references orgs(id),
  club text not null,
  day date not null,
  kind text not null,                      -- the checklist's key
  title text not null,
  items jsonb not null,                    -- [{ q, a: 'yes' | 'no' | 'na', note, fixed: { at, by, note } }]
  extra jsonb not null default '{}',       -- fire drill: { started, minutes, children, staff }
  notes text,
  staff_id uuid references staff(id) on delete set null,
  staff_name text not null,
  signature text not null,
  done_at timestamptz not null default now(),
  open_issues int not null default 0,      -- problems found and not put right yet
  voided_at timestamptz,
  voided_by text,
  void_reason text
);
create index if not exists safety_checks_club_day on safety_checks (org_id, club, day desc);
alter table safety_checks enable row level security;
drop policy if exists safety_checks_read on safety_checks;
create policy safety_checks_read on safety_checks for select to authenticated using ((select is_admin()));
drop policy if exists safety_checks_org on safety_checks;
create policy safety_checks_org on safety_checks as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on safety_checks from anon;
revoke insert, update, delete, truncate on safety_checks from authenticated;
grant select on safety_checks to authenticated;

-- Deleting a club deletes its safety checks too
create or replace function club_safety_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from safety_checks where org_id = old.org_id and club = old.slug;
  return null;
end $$;
revoke all on function club_safety_delete() from public, anon, authenticated;
drop trigger if exists club_safety_delete on clubs;
create trigger club_safety_delete after delete on clubs for each row execute function club_safety_delete();

-- May this person do this club's checks? Admins: their business's clubs. Others: the 'safety' tick, and on shift there.
create or replace function safety_club_ok(p_club text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from clubs c where c.org_id = current_org_id() and c.slug = p_club and (c.features is null or 'safety' = any(c.features)))
    and exists (select 1 from staff s where s.id = current_staff_id() and s.status in ('invited', 'active')
      and (s.role = 'admin' or (has_staff_permission('safety') and p_club = any(my_onshift_club_slugs()))))
$$;

-- Save a finished check, for today (London)
create or replace function safety_save(p_id uuid, p_club text, p_kind text, p_title text, p_items jsonb, p_extra jsonb, p_notes text, p_signature text) returns void
language plpgsql security definer set search_path = public as $$
declare x jsonb; list jsonb := '[]'; bad int := 0; me staff; ex jsonb;
begin
  if not safety_club_ok(p_club) then raise exception 'You can do a club''s safety checks only while you''re on shift there, if your role has Safety checks'; end if;
  select * into me from staff where id = current_staff_id();
  if p_id is null or coalesce(btrim(p_kind), '') = '' or length(p_kind) > 40 or coalesce(btrim(p_title), '') = '' then raise exception 'Something is missing: please open the check again'; end if;
  if coalesce(jsonb_typeof(p_items), '') <> 'array' or jsonb_array_length(p_items) not between 1 and 60 then raise exception 'This checklist has no questions'; end if;
  if coalesce(p_signature, '') not like 'data:image/png;base64,%' or length(p_signature) > 500000 then raise exception 'Please sign in the box'; end if;
  for x in select e from jsonb_array_elements(p_items) e loop
    if coalesce(btrim(x ->> 'q'), '') = '' or coalesce(x ->> 'a', '') not in ('yes', 'no', 'na') then raise exception 'Please answer every question'; end if;
    if x ->> 'a' = 'no' then
      if coalesce(btrim(x ->> 'note'), '') = '' then raise exception 'Please say what the problem is'; end if;
      bad := bad + 1;
    end if;
    list := list || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('q', left(btrim(x ->> 'q'), 300), 'a', x ->> 'a', 'note', nullif(left(btrim(coalesce(x ->> 'note', '')), 1000), ''))));
  end loop;
  select coalesce(jsonb_object_agg(k, left(v, 60)), '{}') into ex
    from jsonb_each_text(case when jsonb_typeof(p_extra) = 'object' then p_extra else '{}' end) e(k, v)
    where k in ('started', 'minutes', 'children', 'staff') and btrim(coalesce(v, '')) <> '';
  insert into safety_checks (id, org_id, club, day, kind, title, items, extra, notes, staff_id, staff_name, signature, open_issues)
    values (p_id, current_org_id(), p_club, (now() at time zone 'Europe/London')::date, btrim(p_kind), left(btrim(p_title), 120), list, ex,
      nullif(left(btrim(coalesce(p_notes, '')), 2000), ''), me.id, me.name, p_signature, bad)
    on conflict (id) do nothing;
end $$;

-- Admins: a problem has been put right (question number from 0), with what was done
create or replace function safety_fix(p_id uuid, p_item int, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare c safety_checks; who text;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if coalesce(btrim(p_note), '') = '' then raise exception 'Please say what was done'; end if;
  select * into c from safety_checks where id = p_id and org_id = current_org_id() for update;
  if c.id is null or c.voided_at is not null or p_item is null or p_item < 0 or coalesce(c.items -> p_item ->> 'a', '') <> 'no' then raise exception 'This problem isn''t there any more'; end if;
  if c.items -> p_item ? 'fixed' then raise exception 'This problem has already been put right'; end if;
  select name into who from staff where id = current_staff_id();
  update safety_checks set open_issues = greatest(0, open_issues - 1),
      items = jsonb_set(items, array[p_item::text, 'fixed'], jsonb_build_object('at', now(), 'by', who, 'note', left(btrim(p_note), 1000)))
    where id = c.id;
end $$;

-- Admins: a check saved by mistake stays on record, marked with who said so and why, and no longer counts
create or replace function safety_void(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Please give a reason'; end if;
  update safety_checks set voided_at = now(), voided_by = (select name from staff where id = current_staff_id()), void_reason = left(btrim(p_reason), 500), open_issues = 0
    where id = p_id and org_id = current_org_id() and voided_at is null;
  if not found then raise exception 'This check isn''t there any more, or is already marked as a mistake'; end if;
end $$;

-- Staff app › Today: the clubs this person is on shift at now whose checks they can do, and when each was last done
-- (no answers or signatures)
create or replace function staff_safety() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('club', c.slug, 'label', coalesce(nullif(c.label, ''), c.name, c.slug),
      'last', (select coalesce(jsonb_agg(jsonb_build_object('kind', l.kind, 'day', l.day, 'done_at', l.done_at, 'staff_name', l.staff_name, 'open_issues', l.open_issues)), '[]'::jsonb)
        from (select distinct on (k.kind) k.kind, k.day, k.done_at, k.staff_name, k.open_issues from safety_checks k
          where k.org_id = c.org_id and k.club = c.slug and k.voided_at is null order by k.kind, k.done_at desc) l)) order by c.sort, c.name), '[]'::jsonb)
  from clubs c
  where c.org_id = current_org_id() and safety_club_ok(c.slug)
    and exists (select 1 from time_entries e join sites v on v.id = e.site_id
      where e.staff_id = current_staff_id() and e.actual_end is null and e.org_id = c.org_id and v.club_slug = c.slug)
$$;

revoke all on function safety_club_ok(text), safety_save(uuid, text, text, text, jsonb, jsonb, text, text), safety_fix(uuid, int, text), safety_void(uuid, text), staff_safety() from public, anon;
grant execute on function safety_club_ok(text), safety_save(uuid, text, text, text, jsonb, jsonb, text, text), safety_fix(uuid, int, text), safety_void(uuid, text), staff_safety() to authenticated;

-- A franchisee's first club starts with the safety checks too (otherwise as migration 083)
create or replace function clubs_features_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('ff.club_features', true), '') = 'on' or is_super_user() then return new; end if;
  if tg_op = 'INSERT' then
    new.features := coalesce(
      (select c.features from clubs c where c.org_id = new.org_id and c.slug <> new.slug order by c.sort, c.name limit 1),
      case when exists (select 1 from clubs c where c.org_id = new.org_id and c.slug <> new.slug) then null
           else array['timesheets','rota','children','accidents','safety','activities','parent_emails','onboarding'] end);
  elsif new.features is distinct from old.features then
    raise exception 'Only the super user can change a club''s features';
  end if;
  return new;
end $$;
revoke execute on function clubs_features_guard() from public, anon, authenticated;
