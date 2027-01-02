-- Fun Fest Hub — migration 109: risk assessment templates for every franchisee
-- Run once in Supabase (after 108): SQL Editor → New query → paste → Run. Safe to run again.
--  • risk_templates(): the first business's own standard forms (not the site's, which is about one building), for the
--    admins of every other franchisee. Only what the form says and its activities: never who filled one in.
--  • risk_templates_add(ids): copies the ones picked into the caller's own business, for all its clubs, with no review
--    date (its own admin checks it and sets one). One with the same name already there is left alone. From then on it's
--    theirs: changing either one doesn't change the other.

create or replace function risk_templates() returns table (id uuid, title text, activities text[], clubs text[], risks int)
language sql stable security definer set search_path = public as $$
  select f.id, f.title, f.activities, f.clubs, jsonb_array_length(f.content -> 'rows')
  from risk_forms f
  where (select is_admin()) and f.org_id = '00000000-0000-0000-0000-00000000f001' and (select current_org_id()) <> f.org_id
    and f.archived_at is null and f.standard and not f.every_day
  order by f.title, f.id
$$;

create or replace function risk_templates_add(p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare o uuid := current_org_id(); n int;
begin
  if o is null or not is_admin() then raise exception 'Only an admin can add risk assessments'; end if;
  perform pg_advisory_xact_lock(hashtext('risk_templates_add' || o));   -- two clicks don't add them twice
  insert into risk_forms (org_id, title, activities, clubs, every_day, content, uploaded_by)
    select o, f.title, f.activities, null, false, f.content, 'Fun Fest template'
    from risk_forms f join risk_templates() t on t.id = f.id
    where f.id = any (p_ids)
      and not exists (select 1 from risk_forms x where x.org_id = o and x.archived_at is null and lower(x.title) = lower(f.title));
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function risk_templates(), risk_templates_add(uuid[]) from public, anon;
grant execute on function risk_templates(), risk_templates_add(uuid[]) to authenticated;

notify pgrst, 'reload schema';
