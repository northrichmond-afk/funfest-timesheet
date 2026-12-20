-- Fun Fest Hub — migration 067: SEND details kept per child (Dashboard › SEND)
-- Run once in Supabase (after 066): SQL Editor → New query → paste → Run. Safe to run again.
--  • send_children: one row per child (parent's email + child's name) with their SEND status and details, when the
--    parent was first asked (requested_at) and the child's latest SEND order (last_site / last_order).
--  • The daily SEND script asks a parent once per child: send_orders() skips the email when every child on the order is
--    already in send_children as asked (or details received / not needed), and just moves their last order on.
--    send_log() adds / updates the children after the script has emailed.
--  • Filled from the existing send_requests on first run. send_requests (one row per order) stays as it is.
create table if not exists send_children (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  parent_email text not null check (parent_email = lower(btrim(parent_email)) and parent_email <> ''),
  parent_name text,
  child_name text not null,
  child_key text not null check (child_key = lower(btrim(child_key)) and child_key <> ''),
  status text not null default 'asked' check (status in ('asked', 'received', 'not needed')),
  details text,
  requested_at timestamptz,                  -- when the parent was first emailed for this child's details
  last_site text,                            -- the child's latest SEND order
  last_order text,
  last_order_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (org_id, parent_email, child_key)
);
alter table send_children enable row level security;
drop policy if exists send_children_admin on send_children;
create policy send_children_admin on send_children for all to authenticated
  using ((select is_admin())) with check ((select is_admin()));
drop policy if exists send_children_org on send_children;
create policy send_children_org on send_children as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on send_children from anon;

-- Add the children of one SEND order (or move their last order on). p_requested: the parent was emailed just now.
create or replace function send_children_touch(p_org uuid, p_site text, p_order text, p_parent text, p_email text,
  p_children text, p_requested boolean, p_status text default null, p_details text default null)
returns void language plpgsql security definer set search_path = public as $$
declare n text; nice text;
begin
  if coalesce(btrim(p_email), '') = '' then return; end if;
  foreach n in array send_child_names(p_children) loop
    nice := (select btrim(x) from unnest(string_to_array(p_children, ',')) x where lower(btrim(x)) = n limit 1);
    insert into send_children (org_id, parent_email, parent_name, child_name, child_key, status, details, requested_at, last_site, last_order, last_order_at)
    values (p_org, lower(btrim(p_email)), p_parent, coalesce(nice, n), n, coalesce(p_status, 'asked'), p_details,
            case when p_requested then now() end, p_site, p_order, now())
    on conflict (org_id, parent_email, child_key) do update set
      requested_at = coalesce(send_children.requested_at, excluded.requested_at),
      last_site = excluded.last_site, last_order = excluded.last_order, last_order_at = excluded.last_order_at,
      parent_name = coalesce(excluded.parent_name, send_children.parent_name),
      updated_at = now();
  end loop;
end $$;
revoke all on function send_children_touch(uuid, text, text, text, text, text, boolean, text, text) from public, anon, authenticated;

-- First run: one row per child from the existing requests (oldest first, so the latest order ends up as last_order;
-- the details and status come from the most useful request for that child).
do $$
declare rq send_requests;
begin
  for rq in select * from send_requests where coalesce(btrim(parent_email), '') <> '' order by found_at loop
    perform send_children_touch(rq.org_id, rq.site, rq.order_number, rq.parent_name, rq.parent_email, rq.children, false);
    update send_children c set requested_at = coalesce(c.requested_at, rq.emailed_at), last_order_at = rq.found_at
      where c.org_id = rq.org_id and c.parent_email = lower(btrim(rq.parent_email)) and c.child_key = any(send_child_names(rq.children))
        and c.last_order = rq.order_number;
  end loop;
  update send_children c set (status, details) = (
      select q.status, q.details from send_requests q
      where q.org_id = c.org_id and lower(btrim(q.parent_email)) = c.parent_email and c.child_key = any(send_child_names(q.children))
      order by (q.details is not null) desc, (q.status = 'received') desc, (q.status = 'not needed') desc, q.updated_at desc limit 1)
  where c.details is null and c.status = 'asked';
end $$;

-- The script: who booked these orders? A parent is emailed only for a child not asked about before.
create or replace function send_orders(p_key text, p_refs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := send_org_for_key(p_key); out jsonb := '[]'; r jsonb; v_site text; ord recon_orders; prev send_children;
  kids text[]; asked text[]; v_done boolean;
begin
  if o is null then raise exception 'Unknown key'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_refs, '[]')) loop
    v_site := (select slug from clubs where org_id = o and active
      and (lower(label) = lower(r->>'club') or lower(name) = lower(r->>'club') or lower(name) like '%' || lower(r->>'club'))
      order by sort limit 1);
    ord := null; prev := null;
    if v_site is not null then
      select * into ord from recon_orders where org_id = o and recon_orders.site = v_site and number = r->>'number' limit 1;
    end if;
    v_done := exists (select 1 from send_requests q where q.org_id = o and q.site = v_site and q.order_number = r->>'number');
    if not v_done and ord.order_id is not null and coalesce(trim(ord.email), '') <> '' then
      kids := send_child_names(ord.children);
      select coalesce(array_agg(child_key), '{}') into asked from send_children c
      where c.org_id = o and c.parent_email = lower(btrim(ord.email))
        and (c.requested_at is not null or c.status in ('received', 'not needed'));
      if cardinality(kids) > 0 and kids <@ asked then
        -- every child already asked about: no email, just record the order and move each child's last order on
        select * into prev from send_children c
        where c.org_id = o and c.parent_email = lower(btrim(ord.email)) and c.child_key = any(kids)
        order by (c.details is not null) desc, c.updated_at desc limit 1;
        insert into send_requests (org_id, site, order_number, order_id, parent_name, parent_email, children, status, details, same_as)
        values (o, v_site, r->>'number', ord.order_id, ord.parent, lower(trim(ord.email)), ord.children, prev.status, prev.details,
                coalesce(prev.last_order, 'earlier order'))
        on conflict (org_id, site, order_number) do nothing;
        perform send_children_touch(o, v_site, r->>'number', ord.parent, ord.email, ord.children, false);
        v_done := true;
      end if;
    end if;
    out := out || jsonb_build_array(jsonb_build_object('club', r->>'club', 'number', r->>'number', 'site', v_site,
      'found', ord.order_id is not null, 'order_id', ord.order_id, 'parent', ord.parent, 'email', ord.email, 'children', ord.children,
      'done', v_done));
  end loop;
  return out;
end $$;

-- The script: record what it did (as before), and add / update the children of each order.
create or replace function send_log(p_key text, p_items jsonb, p_result text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := send_org_for_key(p_key); i jsonb;
begin
  if o is null then raise exception 'Unknown key'; end if;
  for i in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    insert into send_requests (org_id, site, order_number, order_id, parent_name, parent_email, children, dates, ehcp, emailed_at, email_error)
    values (o, i->>'site', i->>'number', nullif(i->>'order_id', '')::int, i->>'parent', lower(i->>'email'), i->>'children', i->>'dates',
            nullif(i->>'ehcp', ''), case when (i->>'emailed')::boolean then now() end, nullif(i->>'error', ''))
    on conflict (org_id, site, order_number) do update set
      emailed_at = coalesce(send_requests.emailed_at, excluded.emailed_at),
      email_error = case when excluded.emailed_at is not null then null else excluded.email_error end,
      dates = coalesce(excluded.dates, send_requests.dates), ehcp = coalesce(excluded.ehcp, send_requests.ehcp), updated_at = now();
    perform send_children_touch(o, i->>'site', i->>'number', i->>'parent', i->>'email', i->>'children', coalesce((i->>'emailed')::boolean, false));
  end loop;
  update settings set send_last_run = now(), send_run_now = false, send_last_result = p_result where id = 1 and org_id = o;
end $$;
revoke all on function send_orders(text, jsonb) from public;
revoke all on function send_log(text, jsonb, text) from public;
grant execute on function send_orders(text, jsonb) to anon, authenticated;
grant execute on function send_log(text, jsonb, text) to anon, authenticated;

-- Admin: save a child's SEND details (Dashboard › SEND, or the SEND button on an order). Copies them onto every
-- SEND order of that child (same parent email and child name), so the register and highlights show them too.
create or replace function admin_send_child_save(p_email text, p_child text, p_status text, p_details text,
  p_parent text default null, p_site text default null, p_order text default null)
returns send_children language plpgsql security definer set search_path = public as $$
declare o uuid := current_org_id(); k text := lower(btrim(p_child)); e text := lower(btrim(p_email)); c send_children;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if coalesce(e, '') = '' or coalesce(k, '') = '' then raise exception 'The parent''s email and the child''s name are needed'; end if;
  if p_status not in ('asked', 'received', 'not needed') then raise exception 'Unknown status'; end if;
  insert into send_children (org_id, parent_email, parent_name, child_name, child_key, status, details, last_site, last_order, last_order_at)
  values (o, e, p_parent, btrim(p_child), k, p_status, nullif(btrim(coalesce(p_details, '')), ''), p_site, p_order, case when p_order is not null then now() end)
  on conflict (org_id, parent_email, child_key) do update set status = excluded.status, details = excluded.details,
    parent_name = coalesce(excluded.parent_name, send_children.parent_name), updated_at = now()
  returning * into c;
  update send_requests q set status = c.status, details = c.details, updated_at = now()
  where q.org_id = o and lower(btrim(q.parent_email)) = e and k = any(send_child_names(q.children))
    and cardinality(send_child_names(q.children)) = 1;   -- orders with only this child (an order with brothers or sisters keeps its own wording)
  return c;
end $$;
revoke all on function admin_send_child_save(text, text, text, text, text, text, text) from public, anon;
grant execute on function admin_send_child_save(text, text, text, text, text, text, text) to authenticated;

-- Admin: the parent was emailed for this child's details from Dashboard › SEND (✉ Request).
create or replace function admin_send_child_requested(p_id uuid) returns send_children
language plpgsql security definer set search_path = public as $$
declare c send_children;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update send_children set requested_at = coalesce(requested_at, now()), updated_at = now()
  where id = p_id and org_id = current_org_id() returning * into c;
  if c.id is null then raise exception 'Child not found'; end if;
  return c;
end $$;
revoke all on function admin_send_child_requested(uuid) from public, anon;
grant execute on function admin_send_child_requested(uuid) to authenticated;
