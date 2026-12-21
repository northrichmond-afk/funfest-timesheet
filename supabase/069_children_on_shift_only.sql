-- Fun Fest Hub — migration 069: children and orders only while on shift at that club
-- Run once in Supabase (after 068): SQL Editor → New query → paste → Run. Safe to run again.
-- Everyone except Admin / Tester (staff.role = 'admin') sees a club's attending children and its orders only while
-- they're on shift at one of that club's venues (an open time entry there):
--  • staff app › Children (register, QR scan, sign in / out, accident forms at collection): staff_scan_club_ok()
--  • admin pages opened by managers / deputies in limited mode: Payments (orders, booking lines, card payments,
--    AutoPay, SEND records, overrides / notes, credits) and Invoices (invoice_get_order)
-- Reports (hours) still follow the clubs of their venues (my_club_slugs), on shift or not.

-- The clubs this person is on shift at right now (admins and testers: every club of the franchisee)
create or replace function my_onshift_club_slugs() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct c.slug), '{}') from clubs c
  where c.org_id = current_org_id() and (is_admin() or exists (
    select 1 from time_entries e join sites v on v.id = e.site_id
    where e.staff_id = current_staff_id() and e.actual_end is null and e.org_id = c.org_id and v.club_slug = c.slug))
$$;
revoke execute on function my_onshift_club_slugs() from public, anon;
grant execute on function my_onshift_club_slugs() to authenticated;

-- Staff app › Children: the Children permission, an invited / active staff member, and on shift at that club
create or replace function staff_scan_club_ok(p_club text) returns boolean
language sql stable security definer set search_path = public as $$
  select has_staff_permission('children') and exists (select 1 from staff s where s.id = current_staff_id() and s.status in ('invited', 'active')
    and (s.role = 'admin' or p_club = any(my_onshift_club_slugs())))
$$;
revoke execute on function staff_scan_club_ok(text) from public, anon;
grant execute on function staff_scan_club_ok(text) to authenticated;

-- Admin pages in limited mode: orders and everything about them only for the clubs they're on shift at
do $$
declare t text;
begin
  foreach t in array array['recon_orders', 'booking_lines', 'pp_payments', 'autopay_lines', 'send_requests'] loop
    execute format('drop policy if exists %I on %I', t || '_area', t);
    execute format('create policy %I on %I for all to authenticated using ((select has_admin_area(''payments'')) and site = any((select my_onshift_club_slugs())::text[])) with check ((select has_admin_area(''payments'')) and site = any((select my_onshift_club_slugs())::text[]))', t || '_area', t);
  end loop;
end $$;
drop policy if exists recon_overrides_area on recon_overrides;
create policy recon_overrides_area on recon_overrides for all to authenticated
  using ((select has_admin_area('payments')) and (site = any((select my_onshift_club_slugs())::text[]) or site in ('_bank', '_closed', '_files', '_dismissed')
         or (site like 'note:%' and substr(site, 6) = any((select my_onshift_club_slugs())::text[]))))
  with check ((select has_admin_area('payments')) and (site = any((select my_onshift_club_slugs())::text[]) or site in ('_bank', '_closed', '_files', '_dismissed')
         or (site like 'note:%' and substr(site, 6) = any((select my_onshift_club_slugs())::text[]))));
drop policy if exists parent_credits_area on parent_credits;
create policy parent_credits_area on parent_credits for all to authenticated
  using ((select has_admin_area('payments')) and (site = any((select my_onshift_club_slugs())::text[])
         or (site is null and cardinality((select my_onshift_club_slugs())::text[]) > 0)))
  with check ((select has_admin_area('payments')) and (site = any((select my_onshift_club_slugs())::text[])
         or (site is null and cardinality((select my_onshift_club_slugs())::text[]) > 0)));

-- Invoices: the order is fetched only for a club they're on shift at (the rest of the function is unchanged)
do $$
declare src text;
begin
  select pg_get_functiondef('invoice_get_order(text, text)'::regprocedure) into src;
  if position('my_onshift_club_slugs' in src) > 0 then
    null;   -- already changed (running this again)
  elsif position('any(my_club_slugs())) then raise exception' in src) = 0 then
    raise exception 'invoice_get_order: club check not found';
  else
    src := replace(src, 'if not (p_site = any(my_club_slugs())) then raise exception ''You can only make invoices for your own club''; end if;',
                         'if not (p_site = any(my_onshift_club_slugs())) then raise exception ''You can only see orders for a club you''''re on shift at''; end if;');
    execute src;
  end if;
end $$;
