-- Fun Fest Timesheet — migration 023: PonchoPay webhooks (key on Admin › Settings, events table)
-- Run once in Supabase (after 022): SQL Editor → New query → paste → Run. Safe to run again.

-- PonchoPay webhooks: the integration key (to check each message is really from PonchoPay)
-- and the events received. The key can be saved by an admin but never read back through the API.
alter table recon_secrets add column if not exists pp_key text;

create or replace function recon_set_pp_key(p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only admins can do this'; end if;
  insert into recon_secrets (org_id, id, pp_key, updated_at) values (current_org_id(), 1, nullif(trim(p_key), ''), now())
  on conflict (org_id) do update set pp_key = excluded.pp_key, updated_at = now();
end $$;
revoke all on function recon_set_pp_key(text) from public, anon;
grant execute on function recon_set_pp_key(text) to authenticated;

create or replace function recon_pp_key_saved() returns boolean
language sql security definer set search_path = public as $$
  select is_admin() and exists (select 1 from recon_secrets where org_id = current_org_id() and pp_key is not null);
$$;
grant execute on function recon_pp_key_saved() to authenticated;

-- Events PonchoPay sent (written only by the ponchopay-webhook Edge Function, with the service role)
create table if not exists pp_events (
  id bigserial primary key,
  org_id uuid not null default current_org_id() references orgs(id),
  event text,
  reference text,
  payload jsonb not null,
  received_at timestamptz not null default now()
);
create index if not exists pp_events_org_time on pp_events (org_id, received_at desc);
alter table pp_events enable row level security;
drop policy if exists pp_events_read on pp_events;
create policy pp_events_read on pp_events for select to authenticated using ((select is_admin()));
drop policy if exists pp_events_org on pp_events;
create policy pp_events_org on pp_events as restrictive for all to authenticated using (org_id = (select current_org_id()));

-- The WordPress login moved to Admin › Settings: say so when it's missing
create or replace function club_test_connection(p_slug text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare c clubs; sec recon_secrets; resp record; n int;
begin
  if not is_admin() then raise exception 'Only admins can do this'; end if;
  select * into c from clubs where slug = p_slug and org_id = current_org_id();
  if c.slug is null then raise exception 'Club not found'; end if;
  select * into sec from recon_secrets where org_id = current_org_id();
  if sec.wp_user is null or sec.wp_pass is null then
    return jsonb_build_object('ok', false, 'message', 'No WordPress login saved yet: save it under Admin › Settings › Website connection.');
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
