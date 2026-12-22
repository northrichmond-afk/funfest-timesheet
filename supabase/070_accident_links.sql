-- Fun Fest Hub — migration 070: accident forms linked to the child and the staff
-- The child picked from the day's booked children is saved by their register key (child_key), and the staff
-- picked as staff / witness (from those at the club that day) by their staff ids (staff_ids). At collection the
-- form is found by the child's key first, then by name as before (older forms and names typed by hand).

alter table accident_reports add column if not exists child_key text;
alter table accident_reports add column if not exists staff_ids uuid[] not null default '{}';
create index if not exists accident_reports_child_key on accident_reports (club, child_key) where signed_at is null;

-- staff app, at collection: the unsigned forms for these children (by key, else by name)
drop function if exists staff_accidents_unsigned(text, text[]);
create or replace function staff_accidents_unsigned(p_club text, p_names text[], p_keys text[] default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not staff_scan_club_ok(p_club) then raise exception 'Not allowed for this club'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'involved', a.involved, 'child_name', a.child_name, 'child_key', a.child_key,
      'child_age_group', a.child_age_group, 'date_of_birth', a.date_of_birth, 'occurred_at', a.occurred_at, 'location', a.location,
      'lead_up', a.lead_up, 'what_happened', a.what_happened, 'injury', a.injury, 'first_aid', a.first_aid,
      'head_monitoring', a.head_monitoring, 'head_info_shared', a.head_info_shared,
      'treated_by', a.treated_by, 'witnesses', a.witnesses, 'body_map', a.body_map) order by a.occurred_at)
    from accident_reports a
    where a.org_id = current_org_id() and a.club = p_club and a.signed_at is null and a.involved = 'Child'
      and ((a.child_key is not null and a.child_key = any(coalesce(p_keys, '{}')))
        or exists (select 1 from unnest(p_names) n where accident_name_match(a.child_name, n)))), '[]'::jsonb);
end $$;
revoke all on function staff_accidents_unsigned(text, text[], text[]) from public, anon;
grant execute on function staff_accidents_unsigned(text, text[], text[]) to authenticated;
