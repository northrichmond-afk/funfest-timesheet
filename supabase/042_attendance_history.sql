-- Fun Fest Hub — migration 042: a history (audit trail) of the attendance register
-- Run once in Supabase (after 041): SQL Editor → New query → paste → Run. Safe to run again.
-- Every time a child is marked arrived, collected (departed) or absent on Attending children, or one of those is
-- undone or the absent note changes, a row is written here by the database itself, with the admin who did it and
-- the time. Rows can't be changed or deleted from the app. Shown on Admin › History, by date.
create table if not exists attendance_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  club text not null,
  day date not null,                     -- the register day
  child_key text not null,
  child_name text not null,
  action text not null,                  -- arrived · departed · absent · absent note · undo arrived · undo departed · not absent
  detail text,                           -- dropped off / collected by, or the absent note
  by_staff uuid references staff(id) on delete set null,
  by_name text,                          -- kept even if the staff record goes
  at timestamptz not null default clock_timestamp()
);
create index if not exists attendance_log_at on attendance_log (org_id, at);
create index if not exists attendance_log_day on attendance_log (org_id, day);
alter table attendance_log enable row level security;
drop policy if exists attendance_log_read on attendance_log;
create policy attendance_log_read on attendance_log for select to authenticated using ((select is_admin()));
drop policy if exists attendance_log_org on attendance_log;
create policy attendance_log_org on attendance_log as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke insert, update, delete on attendance_log from anon, authenticated;   -- only the trigger writes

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
  return new;
end $$;

drop trigger if exists attendance_log_write on attendance;
create trigger attendance_log_write after insert or update on attendance
  for each row execute function attendance_log_write();
