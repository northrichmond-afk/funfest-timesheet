-- Fun Fest Hub — migration 052: open Reports, Invoices, Payments and Info to roles ticked in Setup › Roles and permissions
-- Run once in Supabase (after 051): SQL Editor → New query → paste → Run. Safe to run again.
-- Admin and Tester keep full access. A Staff / Manager / Deputy Manager role ticked for one of these areas can open
-- that admin page, limited to the clubs of their venues:
--  • reports:  hours only (time entries and rota of their clubs' venues, staff names; no pay rates)
--  • invoices: orders fetched by the database (invoice_get_order), so nobody's browser gets the WordPress login
--  • payments: orders, card payments, credits, AutoPay and SEND records of their clubs; the bank list is shared
--  • info:     useful links and school emails
-- An admin area must be ticked explicitly (no ticks saved = no admin pages), unlike the staff app tabs.

-- Explicitly ticked for this person's role (or an admin)
create or replace function has_admin_area(p_area text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or exists (
    select 1 from staff s join orgs o on o.id = s.org_id
    where s.id = current_staff_id() and s.status in ('invited', 'active')
      and jsonb_typeof(o.details->'permissions'->s.job_role) = 'array'
      and (o.details->'permissions'->s.job_role) ? p_area)
$$;
revoke execute on function has_admin_area(text) from public, anon;
grant execute on function has_admin_area(text) to authenticated;

-- The clubs (slugs) and venue ids this person works with: admins every club of the franchisee
create or replace function my_club_slugs() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct c.slug), '{}') from clubs c
  where c.org_id = current_org_id() and (is_admin() or exists (
    select 1 from staff s join sites v on v.org_id = s.org_id and v.club_slug = c.slug
    where s.id = current_staff_id() and (v.id = s.default_site_id or v.id = any(s.site_ids))))
$$;
create or replace function my_club_site_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(v.id), '{}') from sites v where v.org_id = current_org_id() and v.club_slug = any(my_club_slugs())
$$;
revoke execute on function my_club_slugs() from public, anon;
revoke execute on function my_club_site_ids() from public, anon;
grant execute on function my_club_slugs() to authenticated;
grant execute on function my_club_site_ids() to authenticated;

-- ── Payments ──────────────────────────────────────────────────────────────────
do $$
declare t text;
begin
  -- tables with a club (site) column: read and write rows of my clubs
  foreach t in array array['recon_orders', 'booking_lines', 'pp_payments', 'autopay_lines', 'send_requests'] loop
    execute format('drop policy if exists %I on %I', t || '_area', t);
    execute format('create policy %I on %I for all to authenticated using (has_admin_area(''payments'') and site = any(my_club_slugs())) with check (has_admin_area(''payments'') and site = any(my_club_slugs()))', t || '_area', t);
  end loop;
  -- shared across clubs: the bank list, payouts, PonchoPay messages, payment settings
  foreach t in array array['bank_tx', 'pp_payouts', 'pp_events', 'recon_settings'] loop
    execute format('drop policy if exists %I on %I', t || '_area', t);
    execute format('create policy %I on %I for all to authenticated using (has_admin_area(''payments'')) with check (has_admin_area(''payments''))', t || '_area', t);
  end loop;
end $$;
drop policy if exists recon_overrides_area on recon_overrides;
create policy recon_overrides_area on recon_overrides for all to authenticated
  using (has_admin_area('payments') and (site = any(my_club_slugs()) or site in ('_bank', '_closed', '_files', '_dismissed')
         or (site like 'note:%' and substr(site, 6) = any(my_club_slugs()))))
  with check (has_admin_area('payments') and (site = any(my_club_slugs()) or site in ('_bank', '_closed', '_files', '_dismissed')
         or (site like 'note:%' and substr(site, 6) = any(my_club_slugs()))));
drop policy if exists parent_credits_area on parent_credits;
create policy parent_credits_area on parent_credits for all to authenticated
  using (has_admin_area('payments') and (site is null or site = any(my_club_slugs())))
  with check (has_admin_area('payments') and (site is null or site = any(my_club_slugs())));

-- ── Info ─────────────────────────────────────────────────────────────────────
drop policy if exists useful_contacts_area on useful_contacts;
create policy useful_contacts_area on useful_contacts for all to authenticated
  using (has_admin_area('info')) with check (has_admin_area('info'));

-- ── Reports (hours only) ─────────────────────────────────────────────────────
drop policy if exists entries_area on time_entries;
create policy entries_area on time_entries for select to authenticated
  using (has_admin_area('reports') and site_id = any(my_club_site_ids()));
drop policy if exists shifts_area on planned_shifts;
create policy shifts_area on planned_shifts for select to authenticated
  using (has_admin_area('reports') and site_id = any(my_club_site_ids()));
-- staff names for the admin pages, without pay, contact or personal details (a view, so the rate column stays hidden)
create or replace view staff_names as
  select s.id, s.name, s.role, s.job_role, s.status, s.site_ids, s.default_site_id
  from staff s
  where s.org_id = current_org_id()
    and (is_admin() or ((has_admin_area('reports') or has_admin_area('payments') or has_admin_area('invoices') or has_admin_area('info'))
         and (s.role = 'admin' or s.default_site_id = any(my_club_site_ids()) or s.site_ids && my_club_site_ids())));
revoke all on staff_names from anon;
grant select on staff_names to authenticated;

-- ── Invoices: fetch the order from the club's website in the database ─────────
create or replace function invoice_get_order(p_site text, p_num text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare sec record; base text; resp record; body jsonb; auth text; n text := regexp_replace(coalesce(p_num, ''), '[^0-9]', '', 'g');
begin
  if not has_admin_area('invoices') then raise exception 'You don''t have access to invoices'; end if;
  if not (p_site = any(my_club_slugs())) then raise exception 'You can only make invoices for your own club'; end if;
  if n = '' then raise exception 'Enter an order number'; end if;
  select wp_user, wp_pass into sec from recon_secrets where org_id = current_org_id();
  if sec.wp_user is null or sec.wp_pass is null then raise exception 'The website login isn''t saved yet (Setup › Connections)'; end if;
  base := (select rtrim(website, '/') from clubs where org_id = current_org_id() and slug = p_site);
  if base is null then raise exception 'Unknown club %', p_site; end if;
  auth := 'Basic ' || replace(encode(convert_to(sec.wp_user || ':' || sec.wp_pass, 'UTF8'), 'base64'), E'\n', '');
  perform http_set_curlopt('CURLOPT_TIMEOUT_MS', '20000');
  select * into resp from http(('GET', base || '/wp-json/wc/v3/orders/' || n, array[http_header('Authorization', auth)], null, null)::http_request);
  if resp.status = 200 then return resp.content::jsonb; end if;
  if resp.status in (401, 403) then raise exception 'The website refused the saved login: ask an admin to check Setup › Connections'; end if;
  -- sequential order numbers: the visible number can differ from the internal id
  select * into resp from http(('GET', base || '/wp-json/wc/v3/orders?per_page=20&search=' || n, array[http_header('Authorization', auth)], null, null)::http_request);
  if resp.status = 200 then
    select o into body from jsonb_array_elements(resp.content::jsonb) o where o->>'number' = n limit 1;
    if body is not null then return body; end if;
  end if;
  raise exception 'No order with that number';
end $$;
revoke execute on function invoice_get_order(text, text) from public, anon;
grant execute on function invoice_get_order(text, text) to authenticated;
