-- Fun Fest Hub — migration 044: onboarding report for the platform owner (Admin › Franchisees)
-- Run once in Supabase (after 043): SQL Editor → New query → paste → Run. Safe to run again.
-- For each franchisee, what is set up and what is still missing. Only yes/no answers, counts and club names come
-- back: no staff, parent or child details, and never the saved logins or keys themselves.
create or replace function platform_onboarding_report() returns table (
  id uuid, name text, brand text, created_at timestamptz, owner_email text, owner_signed_in boolean, checks jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_owner() then raise exception 'Only the platform owner can do this'; end if;
  return query
    select o.id, o.name, o.brand, o.created_at,
      (select s.email from staff s where s.org_id = o.id and s.role = 'admin' order by s.created_at limit 1),
      exists (select 1 from staff s where s.org_id = o.id and s.role = 'admin' and s.last_login_at is not null),
      jsonb_build_object(
        'companyNo', coalesce(o.details->>'companyNo', '') <> '',
        'phone', coalesce(o.details->>'phone', '') <> '',
        'address', coalesce(o.details->>'address', '') <> '',
        'sendFrom', coalesce(o.details->>'sendFrom', '') <> '',
        'logo', coalesce(o.details->>'logoUrl', '') <> '',
        'safeguardingPhone', coalesce(o.details->'recruitment'->>'safeguardingPhone', '') <> '',
        'clubs', (select count(*) from clubs c where c.org_id = o.id and c.active),
        'clubsNoInvoice', coalesce((select jsonb_agg(c.label order by c.sort, c.name) from clubs c where c.org_id = o.id and c.active
            and (coalesce(c.details->>'signName', '') = '' or coalesce(c.ofsted, '') = '' or coalesce(c.premises, '') = '')), '[]'),
        'clubsNoVenue', coalesce((select jsonb_agg(c.label order by c.sort, c.name) from clubs c where c.org_id = o.id and c.active
            and not exists (select 1 from sites v where v.org_id = o.id and v.club_slug = c.slug and v.active)), '[]'),
        'wpLogin', exists (select 1 from recon_secrets k where k.org_id = o.id and k.wp_user is not null and k.wp_pass is not null),
        'ordersFetched', (select r.woo_synced_at from recon_settings r where r.org_id = o.id),
        'fetchError', (select r.woo_last_error from recon_settings r where r.org_id = o.id),
        'orders', (select count(*) from recon_orders r where r.org_id = o.id),
        'ppKey', exists (select 1 from recon_secrets k where k.org_id = o.id and k.pp_key is not null),
        'ppEvents', (select count(*) from pp_events e where e.org_id = o.id),
        'startDate', (select r.start_date from recon_settings r where r.org_id = o.id),
        'staff', (select count(*) from staff s where s.org_id = o.id and s.role <> 'admin' and s.status in ('invited', 'active')),
        'staffSignedIn', (select count(*) from staff s where s.org_id = o.id and s.role <> 'admin' and s.last_login_at is not null),
        'rota', (select count(*) from planned_shifts p where p.org_id = o.id),
        'timesheets', (select count(*) from time_entries t where t.org_id = o.id)
      )
    from orgs o order by o.created_at;
end $$;
revoke all on function platform_onboarding_report() from public, anon;
grant execute on function platform_onboarding_report() to authenticated;
