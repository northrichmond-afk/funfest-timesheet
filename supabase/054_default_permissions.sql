-- Fun Fest Hub — migration 054: a new franchisee starts with the platform owner's Roles and permissions
-- Run once in Supabase (after 053): SQL Editor → New query → paste → Run. Safe to run again.
-- platform_create_org copies Setup › Roles and permissions (orgs.details.permissions) from the platform owner's own
-- business at the moment the franchisee is created, so the default follows whatever is ticked there. The new
-- franchisee can change theirs on their own Setup page afterwards.
create or replace function platform_create_org(p_name text, p_brand text, p_owner_name text, p_owner_email text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o uuid; perms jsonb;
begin
  if not is_platform_owner() then raise exception 'Only the platform owner can do this'; end if;
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_owner_name), '') = '' or coalesce(trim(p_owner_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Business name, owner name and a valid owner email are needed';
  end if;
  if exists (select 1 from staff where lower(email) = lower(trim(p_owner_email))) then
    raise exception '% already has an account in the app', trim(p_owner_email);
  end if;
  select details->'permissions' into perms from orgs where id = current_org_id();
  insert into orgs (name, brand, details) values (trim(p_name), coalesce(nullif(trim(p_brand), ''), 'Fun Fest'),
    case when jsonb_typeof(perms) = 'object' then jsonb_build_object('permissions', perms) else '{}'::jsonb end) returning id into o;
  insert into settings (org_id, id) values (o, 1);
  insert into recon_settings (org_id, id) values (o, 1);
  insert into staff (name, email, role, status, org_id) values (trim(p_owner_name), lower(trim(p_owner_email)), 'admin', 'invited', o);
  return o;
end $$;
revoke all on function platform_create_org(text, text, text, text) from public, anon;
grant execute on function platform_create_org(text, text, text, text) to authenticated;
