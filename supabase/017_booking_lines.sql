-- Fun Fest Timesheet — migration 017: Attending children from the database
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
--
-- The daily job (and "Refresh bookings") already fetches every order with its line items.
-- Now each booked session is also saved, so the Attending children page reads the database
-- instead of downloading months of orders from the website each time.
alter table recon_orders add column if not exists phone text;

create table if not exists booking_lines (
  site text not null,
  line_id int not null,
  order_id int not null,
  day date,
  child text,
  child_id text,
  slot text,
  timetable text,
  activity text,
  social_worker text,
  refunded boolean not null default false,
  primary key (site, line_id)
);
create index if not exists booking_lines_day_idx on booking_lines (site, day);
create index if not exists booking_lines_order_idx on booking_lines (site, order_id);
alter table booking_lines enable row level security;
drop policy if exists booking_lines_admin on booking_lines;
create policy booking_lines_admin on booking_lines for all using ((select is_admin())) with check ((select is_admin()));

create or replace function recon_sync_woo_page(p_site text, p_page int, p_after timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  sec recon_secrets;
  base text;
  url text;
  resp record;
  body jsonb;
  pages int := 1;
  n int := 0;
  o jsonb;
  ln jsonb;
  refunded_ids int[];
  since timestamptz;
begin
  if not (is_admin() or session_user in ('postgres', 'supabase_admin')) then raise exception 'Only admins can do this'; end if;   -- admins, or the daily pg_cron job
  select * into sec from recon_secrets where id = 1;
  if sec.wp_user is null or sec.wp_pass is null then raise exception 'Save the WordPress login on the Payments page first'; end if;
  base := case p_site when 'northrichmond' then 'https://fun-fest.co.uk/northrichmond' when 'hounslow' then 'https://fun-fest.co.uk/hounslow' end;
  if base is null then raise exception 'Unknown site %', p_site; end if;
  since := coalesce(p_after, (select start_date from recon_settings where id = 1)::timestamptz);
  url := base || '/wp-json/wc/v3/orders?per_page=100&page=' || p_page || '&orderby=id&order=asc'
      || '&modified_after=' || urlencode(to_char(since at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'))
      || '&_fields=id,number,status,date_created_gmt,total,payment_method,payment_method_title,billing,refunds,line_items,meta_data';
  perform http_set_curlopt('CURLOPT_TIMEOUT_MS', '25000');
  select * into resp from http((
    'GET', url,
    array[http_header('Authorization', 'Basic ' || replace(encode(convert_to(sec.wp_user || ':' || sec.wp_pass, 'UTF8'), 'base64'), E'\n', ''))],
    null, null)::http_request);
  if resp.status <> 200 then
    raise exception 'WooCommerce (%) answered %: %', p_site, resp.status, left(coalesce(resp.content, ''), 200);
  end if;
  select coalesce((select h.value::int from unnest(resp.headers) h where lower(h.field) = 'x-wp-totalpages' limit 1), 1) into pages;
  body := resp.content::jsonb;
  for o in select * from jsonb_array_elements(body) loop
    insert into recon_orders (site, order_id, number, status, created_at, total, refunded, payment_method, payment_title, parent, email, phone, children, booking_id, previous_booking, synced_at)
    values (
      p_site, (o->>'id')::int, o->>'number', o->>'status',
      nullif(o->>'date_created_gmt', '')::timestamp at time zone 'UTC',
      nullif(o->>'total', '')::numeric,
      coalesce((select sum(abs((r->>'total')::numeric)) from jsonb_array_elements(coalesce(o->'refunds', '[]')) r), 0),
      o->>'payment_method', o->>'payment_method_title',
      nullif(trim(coalesce(o->'billing'->>'first_name', '') || ' ' || coalesce(o->'billing'->>'last_name', '')), ''),
      nullif(o->'billing'->>'email', ''),
      nullif(o->'billing'->>'phone', ''),
      (select string_agg(distinct m->>'value', ', ') from jsonb_array_elements(coalesce(o->'line_items', '[]')) li,
              jsonb_array_elements(coalesce(li->'meta_data', '[]')) m where lower(m->>'key') = 'child'),
      (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(o->'meta_data', '[]')) m where m->>'key' = 'booking_id' limit 1),
      (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(o->'meta_data', '[]')) m where m->>'key' = 'previous_booking' limit 1),
      now())
    on conflict (site, order_id) do update set
      number = excluded.number, status = excluded.status, created_at = excluded.created_at, total = excluded.total,
      refunded = excluded.refunded, payment_method = excluded.payment_method, payment_title = excluded.payment_title,
      parent = excluded.parent, email = excluded.email, phone = excluded.phone, children = excluded.children,
      booking_id = excluded.booking_id, previous_booking = excluded.previous_booking, synced_at = now();
    -- each booked session (one line item = one child, one day, AM or PM) for the Attending children page
    delete from booking_lines where site = p_site and order_id = (o->>'id')::int;
    select coalesce(array_agg((rl->>'id')::int), '{}') into refunded_ids
      from jsonb_array_elements(coalesce(o->'refunds', '[]')) r, jsonb_array_elements(coalesce(r->'line_items', '[]')) rl;
    for ln in select * from jsonb_array_elements(coalesce(o->'line_items', '[]')) loop
      insert into booking_lines (site, line_id, order_id, day, child, child_id, slot, timetable, activity, social_worker, refunded)
      select p_site, (ln->>'id')::int, (o->>'id')::int,
        (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = 'Date' limit 1)::date,
        (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = 'Child' limit 1),
        (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = '_child_id' limit 1),
        (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = 'Timeslot' limit 1),
        (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = 'Timetable' limit 1),
        ln->>'name',
        (select nullif(m->>'value', '') from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = '_child_social_worker' limit 1),
        (ln->>'id')::int = any(refunded_ids)
      where exists (select 1 from jsonb_array_elements(coalesce(ln->'meta_data', '[]')) m where m->>'key' = 'Date' and m->>'value' ~ '^\d{4}-\d{2}-\d{2}$')
      on conflict (site, line_id) do nothing;
    end loop;
    n := n + 1;
  end loop;
  return jsonb_build_object('saved', n, 'pages', pages);
end $$;
revoke all on function recon_sync_woo_page(text, int, timestamptz) from public, anon;
grant execute on function recon_sync_woo_page(text, int, timestamptz) to authenticated;

-- Daily at 5am (UK winter time; 6am in summer, as pg_cron runs on UTC)
do $$ begin
  perform cron.unschedule('ff-woo-orders-daily') where exists (select 1 from cron.job where jobname = 'ff-woo-orders-daily');
  perform cron.schedule('ff-woo-orders-daily', '0 5 * * *', 'select public.recon_sync_woo_all()');
end $$;
