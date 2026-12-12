-- Fun Fest Hub — migration 045: delete an archived staff account (Staff › Archived › 🗑 Delete)
-- Run once in Supabase (after 044): SQL Editor → New query → paste → Run. Safe to run again.
--  • admin_staff_delete_check(staff): what would be deleted, or why it can't be (counts only).
--  • admin_delete_staff(staff): deletes an Archived person of the caller's franchisee: their details, files' records,
--    application, references, declarations, DBS checks and rota shifts. Refused if they have any timesheet entries
--    (pay records are kept), if they're an admin, or if it's the caller. Their files in storage are removed by the
--    app first. Each deletion is recorded in data_deletions (kind 'staff'), which can't be changed or deleted.

create or replace function staff_data_counts(p_staff uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'personal details', (select count(*) from staff_profiles where staff_id = p_staff),
    'files', (select count(*) from staff_documents where staff_id = p_staff),
    'applications', (select count(*) from job_applications where staff_id = p_staff),
    'reference requests', (select count(*) from reference_requests where staff_id = p_staff),
    'declarations', (select count(*) from suitability_declarations where staff_id = p_staff),
    'DBS checks', (select count(*) from dbs_status_checks where staff_id = p_staff),
    'rota shifts', (select count(*) from planned_shifts where staff_id = p_staff)
  )
$$;
revoke execute on function staff_data_counts(uuid) from public, anon, authenticated;

create or replace function admin_staff_delete_check(p_staff uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s staff; v_entries int;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into s from staff where id = p_staff and org_id = current_org_id();
  if not found then raise exception 'Staff member not found'; end if;
  select count(*) into v_entries from time_entries where staff_id = p_staff;
  return jsonb_build_object('name', s.name, 'status', s.status, 'admin', s.role = 'admin', 'me', p_staff = current_staff_id(),
    'timesheets', v_entries, 'counts', staff_data_counts(p_staff));
end $$;

create or replace function admin_delete_staff(p_staff uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := current_org_id(); me uuid := current_staff_id(); s staff; who staff; n jsonb;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into s from staff where id = p_staff and org_id = o;
  if not found then raise exception 'Staff member not found'; end if;
  if s.status <> 'archived' then raise exception 'Only archived staff can be deleted: archive them first'; end if;
  if s.role = 'admin' then raise exception 'Admins can''t be deleted: change their role first'; end if;
  if p_staff = me then raise exception 'You can''t delete your own account'; end if;
  if exists (select 1 from time_entries where staff_id = p_staff) then
    raise exception '% has timesheet entries, which are pay records and must be kept: leave them archived', s.name;
  end if;
  n := staff_data_counts(p_staff);
  select * into who from staff where id = me;
  -- keep other records that mention them (who changed or approved something), without the link
  update adjustments set changed_by = null where changed_by = p_staff;
  update correction_requests set resolved_by = null where resolved_by = p_staff;
  update locked_periods set locked_by = null where locked_by = p_staff;
  update parent_credits set created_by = null where created_by = p_staff;
  delete from staff where id = p_staff;   -- details, files' records, application, references, declarations, DBS checks, rota go with it
  insert into data_deletions (org_id, kind, target, target_name, counts, by_staff, by_name, by_email)
  values (o, 'staff', p_staff::text, s.name, n, me, who.name, coalesce(who.email, auth.jwt()->>'email'));
  return n;
end $$;
revoke execute on function admin_staff_delete_check(uuid) from public, anon;
revoke execute on function admin_delete_staff(uuid) from public, anon;
grant execute on function admin_staff_delete_check(uuid) to authenticated;
grant execute on function admin_delete_staff(uuid) to authenticated;
