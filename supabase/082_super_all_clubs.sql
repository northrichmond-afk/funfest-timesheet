-- Fun Fest Hub — migration 082: the super user's club picker lists every franchisee's clubs
-- Run once in Supabase (after 081): SQL Editor → New query → paste → Run. Safe to run again.
-- Club rows are only readable in your own franchisee, so the super user gets names and slugs from this
-- function (nothing else about them); picking another franchisee's club switches with super_switch_org.

create or replace function super_all_clubs()
returns table (org_id uuid, org_name text, slug text, label text, active boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_super_user() then raise exception 'Only the super user can do this'; end if;
  return query
    select o.id, o.name, c.slug, coalesce(nullif(c.label, ''), c.name, c.slug), coalesce(c.active, true)
    from orgs o left join clubs c on c.org_id = o.id
    order by o.name, c.sort, c.name;
end $$;
revoke all on function super_all_clubs() from public, anon;
grant execute on function super_all_clubs() to authenticated;
