-- Fun Fest Hub — migration 041: change the venue of a time entry (Timesheets › Edit)
-- Run once in Supabase (after 040): SQL Editor → New query → paste → Run. Safe to run again.
-- Admins only, within their franchisee; refused in a locked pay period; the change and reason go in the history
-- (adjustments, field "venue", old and new venue names).
create or replace function admin_set_entry_site(p_entry uuid, p_site uuid, p_reason text)
returns json language plpgsql security definer set search_path = public as $$
declare e time_entries; old_name text; new_name text;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  select * into e from time_entries where id = p_entry and org_id = current_org_id();
  if e.id is null then raise exception 'Entry not found'; end if;
  if not exists (select 1 from sites where id = p_site and org_id = current_org_id()) then raise exception 'Venue not found'; end if;
  if e.site_id is not distinct from p_site then return row_to_json(e); end if;
  if is_locked(e.actual_start) then raise exception 'This pay period is locked'; end if;
  select name into old_name from sites where id = e.site_id;
  select name into new_name from sites where id = p_site;
  insert into adjustments (time_entry_id, field_changed, old_value, new_value, reason, changed_by)
  values (e.id, 'venue', old_name, new_name, p_reason, current_staff_id());
  update time_entries set site_id = p_site where id = e.id returning * into e;
  return row_to_json(e);
end $$;

revoke all on function admin_set_entry_site(uuid, uuid, text) from public, anon;
grant execute on function admin_set_entry_site(uuid, uuid, text) to authenticated;
