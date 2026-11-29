-- Fun Fest Timesheet — migration 020: Clubs page and franchisee onboarding
-- Run once in Supabase (after 019): SQL Editor → New query → paste → Run. Safe to run again.

-- Test a club's booking website with the franchisee's saved WordPress login (admins of that franchisee)
create or replace function club_test_connection(p_slug text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare c clubs; sec recon_secrets; resp record; n int;
begin
  if not is_admin() then raise exception 'Only admins can do this'; end if;
  select * into c from clubs where slug = p_slug and org_id = current_org_id();
  if c.slug is null then raise exception 'Club not found'; end if;
  select * into sec from recon_secrets where org_id = current_org_id();
  if sec.wp_user is null or sec.wp_pass is null then
    return jsonb_build_object('ok', false, 'message', 'No WordPress login saved yet: save it under Payments › Data sources (or Invoices › Website connection).');
  end if;
  begin
    perform http_set_curlopt('CURLOPT_TIMEOUT_MS', '15000');
    select * into resp from http(('GET', rtrim(c.website, '/') || '/wp-json/wc/v3/orders?per_page=1&_fields=id',
      array[http_header('Authorization', 'Basic ' || replace(encode(convert_to(sec.wp_user || ':' || sec.wp_pass, 'UTF8'), 'base64'), E'\n', ''))],
      null, null)::http_request);
  exception when others then
    return jsonb_build_object('ok', false, 'message', 'Could not reach ' || c.website || ': ' || sqlerrm);
  end;
  if resp.status = 200 then
    n := coalesce((select h.value::int from unnest(resp.headers) h where lower(h.field) = 'x-wp-total' limit 1), 0);
    return jsonb_build_object('ok', true, 'status', 200, 'orders', n, 'message', 'Connected: ' || n || ' orders on the website');
  end if;
  return jsonb_build_object('ok', false, 'status', resp.status, 'message',
    case when resp.status in (401, 403) then 'The website refused the WordPress login (' || resp.status || '): check the user name and application password, and that the user can manage WooCommerce orders on this site'
         when resp.status = 404 then 'No WooCommerce found at ' || c.website || ' (404): check the website address'
         else 'The website answered ' || resp.status end);
end $$;
revoke all on function club_test_connection(text) from public, anon;
grant execute on function club_test_connection(text) to authenticated;

-- Platform owner: the franchisees, with a few counts (no access to their data)
create or replace function platform_orgs() returns table (
  id uuid, name text, brand text, active boolean, created_at timestamptz,
  clubs int, staff int, admins text, last_sign_in timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_owner() then raise exception 'Only the platform owner can do this'; end if;
  return query
    select o.id, o.name, o.brand, o.active, o.created_at,
      (select count(*)::int from clubs c where c.org_id = o.id),
      (select count(*)::int from staff s where s.org_id = o.id and s.status <> 'left'),
      (select string_agg(s.name || ' <' || s.email || '> ' || s.status, ', ' order by s.name) from staff s where s.org_id = o.id and s.role = 'admin'),
      (select max(s.last_login_at) from staff s where s.org_id = o.id)
    from orgs o order by o.created_at;
end $$;
revoke all on function platform_orgs() from public, anon;
grant execute on function platform_orgs() to authenticated;

-- Platform owner: set up a new franchisee with its owner as admin (they sign in with that email)
create or replace function platform_create_org(p_name text, p_brand text, p_owner_name text, p_owner_email text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  if not is_platform_owner() then raise exception 'Only the platform owner can do this'; end if;
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_owner_name), '') = '' or coalesce(trim(p_owner_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Business name, owner name and a valid owner email are needed';
  end if;
  if exists (select 1 from staff where lower(email) = lower(trim(p_owner_email))) then
    raise exception '% already has an account in the app', trim(p_owner_email);
  end if;
  insert into orgs (name, brand) values (trim(p_name), coalesce(nullif(trim(p_brand), ''), 'Fun Fest')) returning id into o;
  insert into settings (org_id, id) values (o, 1);
  insert into recon_settings (org_id, id) values (o, 1);
  insert into staff (name, email, role, status, org_id) values (trim(p_owner_name), lower(trim(p_owner_email)), 'admin', 'invited', o);
  return o;
end $$;
revoke all on function platform_create_org(text, text, text, text) from public, anon;
grant execute on function platform_create_org(text, text, text, text) to authenticated;
