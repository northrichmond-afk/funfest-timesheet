-- Fun Fest Hub — migration 065: staff record their breaks (staff app › Today › Start break / End break)
-- Run once in Supabase (after 064): SQL Editor → New query → paste → Run. Safe to run again.
-- Breaks are recorded and shown on Timesheets; pay is unchanged (the unpaid break rule in Setup › Staff rules).
create table if not exists shift_breaks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  time_entry_id uuid not null references time_entries(id) on delete cascade,
  staff_id uuid not null references staff(id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at)
);
create index if not exists shift_breaks_entry on shift_breaks (time_entry_id);
create unique index if not exists shift_breaks_one_open on shift_breaks (staff_id) where ended_at is null;
alter table shift_breaks enable row level security;
drop policy if exists shift_breaks_read on shift_breaks;
create policy shift_breaks_read on shift_breaks for select to authenticated
  using (staff_id = (select current_staff_id()) or (select is_admin()));
drop policy if exists shift_breaks_admin on shift_breaks;
create policy shift_breaks_admin on shift_breaks for all to authenticated
  using ((select is_admin())) with check ((select is_admin()));
drop policy if exists shift_breaks_org on shift_breaks;
create policy shift_breaks_org on shift_breaks as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on shift_breaks from anon;

-- Start or end a break on the caller's open shift. p_action: 'start' | 'end'.
create or replace function staff_break(p_action text)
returns json language plpgsql security definer set search_path = public as $$
declare me uuid := current_staff_id(); e time_entries; b shift_breaks;
begin
  if me is null then raise exception 'Not signed in as staff'; end if;
  select * into e from time_entries where staff_id = me and actual_end is null and org_id = current_org_id();
  if e.id is null then return json_build_object('ok', false, 'error', 'You''re not on shift'); end if;
  select * into b from shift_breaks where staff_id = me and ended_at is null;
  if p_action = 'start' then
    if b.id is not null then return json_build_object('ok', false, 'error', 'You''re already on a break'); end if;
    insert into shift_breaks (org_id, time_entry_id, staff_id) values (e.org_id, e.id, me) returning * into b;
  elsif p_action = 'end' then
    if b.id is null then return json_build_object('ok', false, 'error', 'You''re not on a break'); end if;
    update shift_breaks set ended_at = greatest(now(), started_at) where id = b.id returning * into b;
  else
    raise exception 'Unknown action';
  end if;
  return json_build_object('ok', true, 'break', row_to_json(b));
end $$;
revoke all on function staff_break(text) from public, anon;
grant execute on function staff_break(text) to authenticated;

-- A break still open when the shift ends finishes with the shift
create or replace function shift_breaks_close() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.actual_end is not null and old.actual_end is null then
    update shift_breaks set ended_at = greatest(new.actual_end, started_at) where time_entry_id = new.id and ended_at is null;
  end if;
  return new;
end $$;
drop trigger if exists shift_breaks_close on time_entries;
create trigger shift_breaks_close after update of actual_end on time_entries
  for each row execute function shift_breaks_close();
