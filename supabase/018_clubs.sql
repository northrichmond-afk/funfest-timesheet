-- Fun Fest Timesheet — migration 018: clubs in the database
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
--
-- The clubs (North Richmond, Hounslow) were written into the code. They now live in a `clubs` table:
-- name, booking website (e.g. https://fun-fest.co.uk/northrichmond — the orders page is
-- <website>/wp-admin/admin.php?page=wc-orders), premises, Ofsted number and invoice details.
-- Clock-in venues (`sites`) are linked to their club. The daily order fetch reads the clubs from here.
create table if not exists clubs (
  slug text primary key check (slug ~ '^[a-z0-9-]+$'),
  name text not null,                   -- e.g. Fun Fest North Richmond
  label text not null,                  -- short name, e.g. North Richmond
  website text not null,                -- booking website (WordPress / WooCommerce site of the club)
  premises text,
  ofsted text,
  file_tag text,                        -- used in invoice file names
  details jsonb not null default '{}',  -- invoice details: phone, company, companyNo, signName, signRole, email, sendFrom …
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table clubs enable row level security;
drop policy if exists clubs_read on clubs;
create policy clubs_read on clubs for select to authenticated using (true);          -- every signed-in user can see the club list
drop policy if exists clubs_admin on clubs;
create policy clubs_admin on clubs for all using ((select is_admin())) with check ((select is_admin()));

insert into clubs (slug, name, label, website, premises, ofsted, file_tag, details, sort) values
  ('northrichmond', 'Fun Fest North Richmond', 'North Richmond', 'https://fun-fest.co.uk/northrichmond',
   'King''s C of E, Cumberland Road, Richmond, TW9 3HJ', '2818035', 'NorthRichmond',
   '{"phone":"07545 331344","company":"Vadivu Fun Fest Club Ltd","companyNo":"12924442","signName":"Sugitha Mukunthan","signRole":"Club Owner / Manager"}', 1),
  ('hounslow', 'Fun Fest Hounslow', 'Hounslow', 'https://fun-fest.co.uk/hounslow',
   'The Rosary Catholic Primary School, 10 The Green, Heston, TW5 0RL', '2909023', 'Hounslow',
   '{"phone":"07545 331344","company":"Vadivu Fun Fest Club Ltd","companyNo":"12924442","signName":"Sugitha Mukunthan","signRole":"Club Owner / Manager"}', 2)
on conflict (slug) do nothing;

-- clock-in venues belong to a club
alter table sites add column if not exists club_slug text references clubs(slug);
update sites set club_slug = case when name ~* 'hounslow|rosary|heston' or address ~* 'hounslow|heston|TW5' then 'hounslow' else 'northrichmond' end
  where club_slug is null;

-- the order fetch takes each club's website from the table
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
  base := (select rtrim(website, '/') from clubs where slug = p_site and active);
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

-- the daily fetch goes through every active club
create or replace function recon_sync_woo_all() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  site text; page int; r jsonb; total int := 0;
  since timestamptz := (select coalesce(woo_synced_at - interval '3 days', start_date::timestamptz) from recon_settings where id = 1);
  started timestamptz := now();
begin
  foreach site in array coalesce((select array_agg(slug order by sort, name) from clubs where active), '{}') loop
    page := 1;
    loop
      r := recon_sync_woo_page(site, page, since);
      total := total + (r->>'saved')::int;
      exit when page >= (r->>'pages')::int or (r->>'saved')::int = 0;
      page := page + 1;
    end loop;
  end loop;
  update recon_settings set woo_synced_at = started, woo_last_error = null where id = 1;
  return jsonb_build_object('saved', total);
exception when others then
  update recon_settings set woo_last_error = sqlerrm where id = 1;
  raise;
end $$;
revoke all on function recon_sync_woo_all() from public, anon, authenticated;
