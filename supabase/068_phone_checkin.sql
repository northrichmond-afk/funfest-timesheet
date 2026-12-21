-- Fun Fest Hub — migration 068: mobile phone hand-in at reception (staff app › Today)
-- Run once in Supabase (after 067): SQL Editor → New query → paste → Run. Safe to run again.
--  • When a shift starts the staff app asks the member of staff to hand their phone in at reception (Ofsted / EYFS
--    mobile phone policy). Their answer is recorded: 'asked_yes' (handed in) or 'asked_no'.
--  • While on shift, 📱 Take phone out / 📱 Hand phone in records 'check_out' / 'check_in'.
--  • The phone's status for a shift is its latest event: handed in (asked_yes, check_in) or with the staff member
--    (asked_no, check_out). Shown on Timesheets and in Admin › History (the audit).
create table if not exists phone_events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,   -- order of events (two can share a time)
  org_id uuid not null default current_org_id() references orgs(id),
  staff_id uuid not null references staff(id) on delete cascade,
  time_entry_id uuid not null references time_entries(id) on delete cascade,
  site_id uuid references sites(id) on delete set null,
  event text not null check (event in ('asked_yes', 'asked_no', 'check_in', 'check_out')),
  at timestamptz not null default clock_timestamp()
);
create index if not exists phone_events_entry on phone_events (time_entry_id, seq);
create index if not exists phone_events_org_at on phone_events (org_id, at);
alter table phone_events enable row level security;
drop policy if exists phone_events_read on phone_events;
create policy phone_events_read on phone_events for select to authenticated
  using (staff_id = (select current_staff_id()) or (select is_admin()));
drop policy if exists phone_events_org on phone_events;
create policy phone_events_org on phone_events as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on phone_events from anon;
-- no insert / update / delete policy: events are only written by staff_phone() below, and can't be changed

-- Record a phone event on the caller's open shift. p_event: 'asked_yes' | 'asked_no' | 'check_in' | 'check_out'.
-- Returns { ok, status: 'in' (at reception) | 'out' (with the staff member), at } or { ok: false, error }.
create or replace function staff_phone(p_event text) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := current_staff_id(); e time_entries; last text; ev phone_events;
begin
  if me is null then raise exception 'Not signed in as staff'; end if;
  if p_event not in ('asked_yes', 'asked_no', 'check_in', 'check_out') then raise exception 'Unknown phone event'; end if;
  select * into e from time_entries where staff_id = me and actual_end is null and org_id = current_org_id();
  if e.id is null then return json_build_object('ok', false, 'error', 'You''re not on shift'); end if;
  select event into last from phone_events where time_entry_id = e.id order by seq desc limit 1;
  if p_event in ('asked_yes', 'asked_no') and last is not null then
    return json_build_object('ok', false, 'error', 'Already answered for this shift');
  end if;
  if p_event = 'check_in' and last in ('asked_yes', 'check_in') then
    return json_build_object('ok', false, 'error', 'Your phone is already at reception');
  end if;
  if p_event = 'check_out' and (last is null or last in ('asked_no', 'check_out')) then
    return json_build_object('ok', false, 'error', 'Your phone isn''t at reception');
  end if;
  insert into phone_events (org_id, staff_id, time_entry_id, site_id, event)
  values (e.org_id, me, e.id, e.site_id, p_event) returning * into ev;
  return json_build_object('ok', true, 'status', case when p_event in ('asked_yes', 'check_in') then 'in' else 'out' end, 'at', ev.at);
end $$;
revoke all on function staff_phone(text) from public, anon;
grant execute on function staff_phone(text) to authenticated;
