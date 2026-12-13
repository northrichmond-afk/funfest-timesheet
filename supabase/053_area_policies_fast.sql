-- Fun Fest Hub — migration 053: make the Roles and permissions policies (052) fast again
-- Run once in Supabase (after 052): SQL Editor → New query → paste → Run. Safe to run again.
-- 052's policies called has_admin_area() / my_club_slugs() for every row, so reading bank_tx or pp_payments
-- timed out (500 on Payments). Wrapping each call in (select …) makes Postgres work it out once per query.
-- Who can see what is unchanged.
do $$
declare t text;
begin
  foreach t in array array['recon_orders', 'booking_lines', 'pp_payments', 'autopay_lines', 'send_requests'] loop
    execute format('drop policy if exists %I on %I', t || '_area', t);
    execute format('create policy %I on %I for all to authenticated using ((select has_admin_area(''payments'')) and site = any((select my_club_slugs())::text[])) with check ((select has_admin_area(''payments'')) and site = any((select my_club_slugs())::text[]))', t || '_area', t);
  end loop;
  foreach t in array array['bank_tx', 'pp_payouts', 'pp_events', 'recon_settings'] loop
    execute format('drop policy if exists %I on %I', t || '_area', t);
    execute format('create policy %I on %I for all to authenticated using ((select has_admin_area(''payments''))) with check ((select has_admin_area(''payments'')))', t || '_area', t);
  end loop;
end $$;
drop policy if exists recon_overrides_area on recon_overrides;
create policy recon_overrides_area on recon_overrides for all to authenticated
  using ((select has_admin_area('payments')) and (site = any((select my_club_slugs())::text[]) or site in ('_bank', '_closed', '_files', '_dismissed')
         or (site like 'note:%' and substr(site, 6) = any((select my_club_slugs())::text[]))))
  with check ((select has_admin_area('payments')) and (site = any((select my_club_slugs())::text[]) or site in ('_bank', '_closed', '_files', '_dismissed')
         or (site like 'note:%' and substr(site, 6) = any((select my_club_slugs())::text[]))));
drop policy if exists parent_credits_area on parent_credits;
create policy parent_credits_area on parent_credits for all to authenticated
  using ((select has_admin_area('payments')) and (site is null or site = any((select my_club_slugs())::text[])))
  with check ((select has_admin_area('payments')) and (site is null or site = any((select my_club_slugs())::text[])));
drop policy if exists useful_contacts_area on useful_contacts;
create policy useful_contacts_area on useful_contacts for all to authenticated
  using ((select has_admin_area('info'))) with check ((select has_admin_area('info')));
drop policy if exists entries_area on time_entries;
create policy entries_area on time_entries for select to authenticated
  using ((select has_admin_area('reports')) and site_id = any((select my_club_site_ids())::uuid[]));
drop policy if exists shifts_area on planned_shifts;
create policy shifts_area on planned_shifts for select to authenticated
  using ((select has_admin_area('reports')) and site_id = any((select my_club_site_ids())::uuid[]));
