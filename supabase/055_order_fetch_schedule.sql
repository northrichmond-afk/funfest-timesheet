-- Fun Fest Hub — migration 055: choose when orders are loaded from the website (Setup › Connections › Website connection)
-- Run once in Supabase (after 054): SQL Editor → New query → paste → Run. Safe to run again.
-- Each franchisee picks how often (every 1, 2, 3, 4, 6, 8, 12 or 24 hours) and the first time of day, in UK time
-- (it follows British Summer Time). Standard: every 12 hours from 05:00, so 05:00 and 17:00.
-- One job now runs at the top of every hour and loads the orders of each franchisee whose time it is.
alter table recon_settings add column if not exists woo_every_hours int not null default 12;
alter table recon_settings add column if not exists woo_start_hour int not null default 5;
do $$ begin
  alter table recon_settings add constraint recon_settings_woo_every_ok check (woo_every_hours in (1, 2, 3, 4, 6, 8, 12, 24));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table recon_settings add constraint recon_settings_woo_start_ok check (woo_start_hour between 0 and 23);
exception when duplicate_object then null; end $$;

-- Is it time to load this franchisee's orders, at this UK hour?
create or replace function woo_fetch_due(p_every int, p_start int, p_hour int) returns boolean
language sql immutable as $$
  select ((p_hour - p_start) % p_every + p_every) % p_every = 0
$$;

-- p_due_only: the hourly job loads only the franchisees whose time it is; called without it, all of them
drop function if exists recon_sync_woo_all();
create or replace function recon_sync_woo_all(p_due_only boolean default false) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  o uuid; site text; page int; r jsonb; total int := 0; since timestamptz; started timestamptz;
  uk_hour int := extract(hour from now() at time zone 'Europe/London');
begin
  for o in select distinct c.org_id from clubs c join recon_settings rs on rs.org_id = c.org_id
           where c.active and (not p_due_only or woo_fetch_due(rs.woo_every_hours, rs.woo_start_hour, uk_hour)) loop
    started := now();
    since := (select coalesce(woo_synced_at - interval '3 days', start_date::timestamptz) from recon_settings where org_id = o);
    begin
      for site in select slug from clubs where active and org_id = o order by sort, name loop
        page := 1;
        loop
          r := recon_sync_woo_page(site, page, since);
          total := total + (r->>'saved')::int;
          exit when page >= (r->>'pages')::int or (r->>'saved')::int = 0;
          page := page + 1;
        end loop;
      end loop;
      update recon_settings set woo_synced_at = started, woo_last_error = null where org_id = o;
    exception when others then
      update recon_settings set woo_last_error = sqlerrm where org_id = o;   -- one franchisee's problem doesn't stop the others
    end;
  end loop;
  return jsonb_build_object('saved', total);
end $$;
revoke all on function recon_sync_woo_all(boolean) from public, anon, authenticated;

-- The old 5am job becomes an hourly one
do $$ begin
  perform cron.unschedule('ff-woo-orders-daily');
exception when others then null; end $$;
do $$ begin
  perform cron.unschedule('ff-woo-orders');
exception when others then null; end $$;
select cron.schedule('ff-woo-orders', '0 * * * *', 'select public.recon_sync_woo_all(true)');
