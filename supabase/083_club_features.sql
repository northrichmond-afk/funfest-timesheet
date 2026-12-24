-- Fun Fest Hub — migration 083: features per club, switched by the super user
-- Run once in Supabase (after 082): SQL Editor → New query → paste → Run. Safe to run again.
--
-- clubs.features: null = every feature (all clubs from before this), else the feature keys the club has
-- (shared/features.js). Only the super user can change it (super_set_club_features). A new club copies its
-- franchisee's other club; a franchisee's first club gets the new-franchisee set. The app hides what's off.

alter table clubs add column if not exists features text[];

create or replace function clubs_features_guard() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('ff.club_features', true), '') = 'on' or is_super_user() then return new; end if;
  if tg_op = 'INSERT' then
    new.features := coalesce(
      (select c.features from clubs c where c.org_id = new.org_id and c.slug <> new.slug order by c.sort, c.name limit 1),
      case when exists (select 1 from clubs c where c.org_id = new.org_id and c.slug <> new.slug) then null
           else array['timesheets','rota','children','accidents','activities','parent_emails','onboarding'] end);
  elsif new.features is distinct from old.features then
    raise exception 'Only the super user can change a club''s features';
  end if;
  return new;
end $$;
drop trigger if exists clubs_features_guard on clubs;
create trigger clubs_features_guard before insert or update on clubs for each row execute function clubs_features_guard();

create or replace function super_set_club_features(p_slug text, p_features text[]) returns text[]
language plpgsql security definer set search_path = public as $$
declare f text[];
begin
  if not is_super_user() then raise exception 'Only the super user can do this'; end if;
  perform set_config('ff.club_features', 'on', true);
  update clubs set features = p_features where slug = p_slug returning features into f;
  perform set_config('ff.club_features', 'off', true);
  if not found then raise exception 'No such club'; end if;
  return f;
end $$;
revoke all on function super_set_club_features(text, text[]) from public, anon;
grant execute on function super_set_club_features(text, text[]) to authenticated;

-- the super user's club list now carries each club's features
drop function if exists super_all_clubs();
create function super_all_clubs()
returns table (org_id uuid, org_name text, slug text, label text, active boolean, features text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_super_user() then raise exception 'Only the super user can do this'; end if;
  return query
    select o.id, o.name, c.slug, coalesce(nullif(c.label, ''), c.name, c.slug), coalesce(c.active, true), c.features
    from orgs o left join clubs c on c.org_id = o.id
    order by o.name, c.sort, c.name;
end $$;
revoke all on function super_all_clubs() from public, anon;
grant execute on function super_all_clubs() to authenticated;
