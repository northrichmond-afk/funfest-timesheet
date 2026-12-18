-- Fun Fest Hub — migration 061: body map on accident forms
-- Run once in Supabase (after 060): SQL Editor → New query → paste → Run. Safe to run again.
-- The injured areas marked on the pictures of Fun Fest's Body Map form (body, head, hands, palms, feet):
-- [{v: picture, x, y}] in that picture's pixels (shared/bodymap.js).
alter table accident_reports add column if not exists body_map jsonb not null default '[]'::jsonb;

-- What the parent reads at collection in the staff app: children's forms, without signatures or the office-use part
create or replace function staff_accidents_unsigned(p_club text, p_names text[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not staff_scan_club_ok(p_club) then raise exception 'Not allowed for this club'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'involved', a.involved, 'child_name', a.child_name,
      'child_age_group', a.child_age_group, 'date_of_birth', a.date_of_birth, 'occurred_at', a.occurred_at, 'location', a.location,
      'lead_up', a.lead_up, 'what_happened', a.what_happened, 'injury', a.injury, 'first_aid', a.first_aid,
      'head_monitoring', a.head_monitoring, 'head_info_shared', a.head_info_shared,
      'treated_by', a.treated_by, 'witnesses', a.witnesses, 'body_map', a.body_map) order by a.occurred_at)
    from accident_reports a
    where a.org_id = current_org_id() and a.club = p_club and a.signed_at is null and a.involved = 'Child'
      and exists (select 1 from unnest(p_names) n where accident_name_match(a.child_name, n))), '[]'::jsonb);
end $$;
revoke all on function staff_accidents_unsigned(text, text[]) from public, anon;
grant execute on function staff_accidents_unsigned(text, text[]) to authenticated;

