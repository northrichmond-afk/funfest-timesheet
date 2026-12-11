-- Fun Fest Hub — migration 037: applicants see their franchisee's recruitment wording (Setup › Recruitment)
-- Run once in Supabase (after 036): SQL Editor → New query → paste → Run. Safe to run again.
-- Applicants can't read the orgs table, so applicant_me() also returns orgs.details.recruitment
-- (references needed, safeguarding text and phone, consents, declaration) and the business phone.
create or replace function applicant_me() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s staff; a job_applications; o orgs;
begin
  select * into s from staff where id = current_applicant_id();
  if s.id is null then return null; end if;
  select * into a from job_applications where staff_id = s.id;
  select * into o from orgs where id = s.org_id;
  return jsonb_build_object('id', s.id, 'name', s.name, 'email', s.email, 'phone', s.phone, 'brand', coalesce(o.brand, 'Fun Fest'),
    'recruitment', coalesce(o.details -> 'recruitment', '{}'::jsonb),
    'data', coalesce(a.data, '{}'::jsonb), 'submitted_at', a.submitted_at, 'updated_at', a.updated_at);
end $$;
revoke all on function applicant_me() from public, anon;
grant execute on function applicant_me() to authenticated;
