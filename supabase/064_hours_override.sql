-- Fun Fest Hub — migration 064: amend the hours actually worked on a timesheet entry (Timesheets › Hours)
-- Run once in Supabase (after 063): SQL Editor → New query → paste → Run. Safe to run again.
-- paid_mins_override: the paid minutes an admin typed in, used instead of the calculated hours (null = calculated).
-- Admins only, within their franchisee; refused in a locked pay period; the change and reason go in the history
-- (adjustments, field "hours worked").
alter table time_entries add column if not exists paid_mins_override integer;
alter table time_entries drop constraint if exists time_entries_paid_override_ok;
alter table time_entries add constraint time_entries_paid_override_ok
  check (paid_mins_override is null or paid_mins_override between 0 and 1440);

create or replace function admin_set_entry_hours(p_entry uuid, p_mins integer, p_reason text)
returns json language plpgsql security definer set search_path = public as $$
declare e time_entries;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  if p_mins is not null and (p_mins < 0 or p_mins > 1440) then raise exception 'Hours must be between 0 and 24'; end if;
  select * into e from time_entries where id = p_entry and org_id = current_org_id();
  if e.id is null then raise exception 'Entry not found'; end if;
  if e.actual_end is null then raise exception 'The shift hasn''t ended yet'; end if;
  if is_locked(e.actual_start) then raise exception 'This pay period is locked'; end if;
  if e.paid_mins_override is not distinct from p_mins then return row_to_json(e); end if;
  insert into adjustments (time_entry_id, field_changed, old_value, new_value, reason, changed_by)
  values (e.id, 'hours worked',
    case when e.paid_mins_override is null then 'calculated' else (e.paid_mins_override / 60) || 'h ' || lpad((e.paid_mins_override % 60)::text, 2, '0') || 'm' end,
    case when p_mins is null then 'calculated' else (p_mins / 60) || 'h ' || lpad((p_mins % 60)::text, 2, '0') || 'm' end,
    p_reason, current_staff_id());
  update time_entries set paid_mins_override = p_mins where id = e.id returning * into e;
  return row_to_json(e);
end $$;

revoke all on function admin_set_entry_hours(uuid, integer, text) from public, anon;
grant execute on function admin_set_entry_hours(uuid, integer, text) to authenticated;
