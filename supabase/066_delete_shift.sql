-- Fun Fest Hub — migration 066: delete a shift (Timesheets › 🗑 Delete)
-- Run once in Supabase (after 065): SQL Editor → New query → paste → Run. Safe to run again.
-- Admins only, within their franchisee; refused in a locked pay period; a reason is required.
-- The shift goes with its change history, change requests and breaks; the deletion itself is kept in
-- data_deletions (kind 'shift': who, when, the shift's times and venue, the reason), which can't be changed.
create or replace function admin_delete_entry(p_entry uuid, p_reason text)
returns json language plpgsql security definer set search_path = public as $$
declare e time_entries; s staff; who staff; v text; d jsonb;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  select * into e from time_entries where id = p_entry and org_id = current_org_id();
  if e.id is null then raise exception 'Shift not found'; end if;
  if is_locked(e.actual_start) then raise exception 'This pay period is locked'; end if;
  select * into s from staff where id = e.staff_id;
  select * into who from staff where id = current_staff_id();
  select name into v from sites where id = e.site_id;
  d := jsonb_build_object(
    'shift', to_char(e.actual_start at time zone 'Europe/London', 'Dy DD Mon YYYY HH24:MI') || '–'
             || coalesce(to_char(e.actual_end at time zone 'Europe/London', 'HH24:MI'), '…'),
    'venue', v, 'reason', trim(p_reason),
    'changes', (select count(*) from adjustments where time_entry_id = e.id),
    'breaks', (select count(*) from shift_breaks where time_entry_id = e.id));
  delete from time_entries where id = e.id;
  insert into data_deletions (org_id, kind, target, target_name, counts, by_staff, by_name, by_email)
  values (e.org_id, 'shift', e.id::text, s.name, d, who.id, who.name, coalesce(who.email, auth.jwt()->>'email'));
  return d;
end $$;
revoke all on function admin_delete_entry(uuid, text) from public, anon;
grant execute on function admin_delete_entry(uuid, text) to authenticated;
