-- Fun Fest Hub — migration 040: an admin can start a staff member's shift from Today › Staff shifts
-- (for someone whose phone won't clock in). Stopping uses admin_update_entry, which already exists.
-- Run once in Supabase (after 039): SQL Editor → New query → paste → Run. Safe to run again.

create or replace function admin_start_shift(p_staff uuid, p_site uuid, p_reason text default 'Started by an admin on Staff shifts')
returns json language plpgsql security definer set search_path = public as $$
declare e time_entries; tz text := (select timezone from settings where id = 1 and org_id = current_org_id());
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if not exists (select 1 from staff where id = p_staff and org_id = current_org_id())
     or (p_site is not null and not exists (select 1 from sites where id = p_site and org_id = current_org_id())) then
    raise exception 'Staff member or venue not found'; end if;
  if exists (select 1 from time_entries where staff_id = p_staff and actual_end is null) then
    raise exception 'Already on shift: stop that shift first'; end if;
  if is_locked(now()) then raise exception 'This pay period is locked'; end if;
  insert into time_entries (staff_id, site_id, planned_shift_id, actual_start, actual_end, source, status, flag_reason)
  values (p_staff, p_site,
          (select id from planned_shifts where staff_id = p_staff and shift_date = (now() at time zone coalesce(tz, 'Europe/London'))::date),
          now(), null, 'admin', 'open', 'Started by admin')
  returning * into e;
  insert into adjustments (time_entry_id, field_changed, old_value, new_value, reason, changed_by)
  values (e.id, 'created', null, e.actual_start::text, coalesce(nullif(trim(p_reason), ''), 'Started by an admin on Staff shifts'), current_staff_id());
  return row_to_json(e);
end $$;

revoke all on function admin_start_shift(uuid, uuid, text) from public, anon;
grant execute on function admin_start_shift(uuid, uuid, text) to authenticated;
