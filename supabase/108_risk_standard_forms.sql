-- Fun Fest Hub — migration 108: risk assessments in one standard layout
-- Run once in Supabase (after 107): SQL Editor → New query → paste → Run. Safe to run again.
--  • risk_forms.content: the form itself, { written, rows: [{ item, hazard, harm, controls, level, left, further }],
--    sections: [{ title, lines }] }. The app draws every one the same way (shared/riskdoc.js), with the club's name and
--    site as its title, so a form no longer has a club written in it. standard = it has one.
--  • A form written in the app needs no file; one that came from a file keeps it.
--  • risk_form_content(id): the content, for admins and for staff on shift who may open the forms.
--  • staff_risk also gives the club's name and venue, and which forms are standard.

alter table risk_forms add column if not exists content jsonb;
alter table risk_forms add column if not exists standard boolean generated always as (content is not null) stored;
alter table risk_forms alter column path drop not null;
alter table risk_forms alter column file_name drop not null;
alter table risk_forms drop constraint if exists risk_forms_has_form;
alter table risk_forms add constraint risk_forms_has_form check (path is not null or content is not null);
alter table risk_forms drop constraint if exists risk_forms_content_ok;
alter table risk_forms add constraint risk_forms_content_ok check (content is null or (jsonb_typeof(content) = 'object' and jsonb_typeof(content -> 'rows') = 'array' and length(content::text) < 200000));

create or replace function risk_form_content(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select f.content from risk_forms f where f.id = p_id and f.org_id = current_org_id() and risk_files_ok()
$$;

create or replace function staff_risk() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('club', c.slug, 'label', coalesce(nullif(c.label, ''), c.name, c.slug), 'name', c.name, 'venue', coalesce(nullif(c.details ->> 'venue', ''), c.details ->> 'premises'),
      'lines', (select coalesce(jsonb_agg(distinct jsonb_build_object('activity', btrim(bl.activity), 'slot', bl.slot)), '[]'::jsonb) from booking_lines bl
        join recon_orders ro on ro.org_id = bl.org_id and ro.site = bl.site and ro.order_id = bl.order_id
        where bl.org_id = c.org_id and bl.site = c.slug and bl.day = (now() at time zone 'Europe/London')::date and not bl.refunded and btrim(coalesce(bl.activity, '')) <> ''
          and coalesce(ro.status, '') not in ('cancelled', 'refunded', 'failed', 'trash', 'pending')),
      'forms', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'title', f.title, 'activities', f.activities, 'clubs', f.clubs, 'every_day', f.every_day, 'path', f.path, 'file_name', f.file_name, 'standard', f.standard, 'review_on', f.review_on) order by f.title), '[]'::jsonb)
        from risk_forms f where f.org_id = c.org_id and f.archived_at is null),
      'records', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'activity_key', r.activity_key, 'form_id', r.form_id, 'staff_name', r.staff_name, 'done_at', r.done_at,
          'signers', (select jsonb_agg(s.name order by s.signed_at) from risk_signatures s where s.record_id = r.id))), '[]'::jsonb)
        from risk_records r where r.org_id = c.org_id and r.club = c.slug and r.day = (now() at time zone 'Europe/London')::date and r.voided_at is null)) order by c.sort, c.name), '[]'::jsonb)
  from clubs c
  where c.org_id = current_org_id() and safety_club_ok(c.slug)
    and exists (select 1 from time_entries e join sites v on v.id = e.site_id
      where e.staff_id = current_staff_id() and e.actual_end is null and e.org_id = c.org_id and v.club_slug = c.slug)
$$;

revoke all on function risk_form_content(uuid), staff_risk() from public, anon;
grant execute on function risk_form_content(uuid), staff_risk() to authenticated;

notify pgrst, 'reload schema';
