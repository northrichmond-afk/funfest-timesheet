-- Fun Fest Hub — migration 056: the welcome email ("Fun Fest Important Information" with the family's QR code),
-- sent automatically to each new family by a Google Apps Script in the club's own Google account.
-- Run once in Supabase (after 055): SQL Editor → New query → paste → Run. Safe to run again.
--  • Per club, switched on in Setup › Email templates › Automatic welcome email (clubs.details.welcomeAuto, and
--    welcomeSince = when it was switched on: only orders created from then on count, so existing families aren't emailed).
--  • Once per family per club: a family (the parent's booking email, else the order) that has been sent it
--    (child_codes.sent_at, also set by the Attending children buttons) isn't sent it again. The family's QR code is the
--    one in child_codes, made here if they have none, so it stays the same for every booking.
--  • Only orders that are live and have a booking from today onwards.
--  • The script (one per club, with its own key) asks welcome_pending() every hour, sends from the club's Gmail and
--    reports back with welcome_done(). Only a hash of each key is kept.
create extension if not exists pgcrypto with schema extensions;

create table if not exists welcome_keys (
  org_id uuid not null default current_org_id() references orgs(id),
  club text not null,
  key_hash text not null,
  created_at timestamptz not null default now(),
  last_run timestamptz,
  last_result text,
  primary key (org_id, club)
);
alter table welcome_keys enable row level security;
drop policy if exists welcome_keys_admin on welcome_keys;
create policy welcome_keys_admin on welcome_keys for select to authenticated using (org_id = (select current_org_id()) and (select is_admin()));

-- Admin: a new key for a club's script (shown once; the old one stops working)
create or replace function welcome_new_key(p_club text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare k text := encode(gen_random_bytes(24), 'hex');
begin
  if not is_admin() then raise exception 'Only admins can do this'; end if;
  if not exists (select 1 from clubs where org_id = current_org_id() and slug = p_club) then raise exception 'Unknown club'; end if;
  insert into welcome_keys (org_id, club, key_hash) values (current_org_id(), p_club, encode(digest(k, 'sha256'), 'hex'))
  on conflict (org_id, club) do update set key_hash = excluded.key_hash, created_at = now();
  return k;
end $$;
revoke all on function welcome_new_key(text) from public, anon;
grant execute on function welcome_new_key(text) to authenticated;

create or replace function welcome_key_club(p_key text, out o uuid, out c text)
language sql security definer stable set search_path = public, extensions as $$
  select org_id, club from welcome_keys where p_key is not null and length(p_key) >= 32
    and key_hash = encode(digest(p_key, 'sha256'), 'hex') limit 1;
$$;
revoke all on function welcome_key_club(text) from public, anon, authenticated;

-- A random family code, as the app makes them (12 characters, no 0/O or 1/I)
create or replace function welcome_new_code() returns text
language sql volatile set search_path = public, extensions as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(b, i) % 32) + 1, 1), '' order by i)
  from (select gen_random_bytes(12) b) x, generate_series(0, 11) i;
$$;
revoke all on function welcome_new_code() from public, anon, authenticated;

-- The script: what to send. Families of this club's new live orders with a booking from today on, not yet sent it.
create or replace function welcome_pending(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k record; cl clubs; og orgs; since timestamptz; f record; fams jsonb := '[]'; v_code text;
  today date := (now() at time zone 'Europe/London')::date;
begin
  select * into k from welcome_key_club(p_key);
  if k.o is null then raise exception 'Unknown key'; end if;
  select * into cl from clubs where org_id = k.o and slug = k.c;
  select * into og from orgs where id = k.o;
  since := nullif(cl.details->>'welcomeSince', '')::timestamptz;
  if cl.slug is not null and cl.active and coalesce((cl.details->>'welcomeAuto')::boolean, false) and since is not null then
    for f in
      select g.* from (
        select x.fkey, (array_agg(x.email order by x.created_at desc))[1] email, (array_agg(x.parent order by x.created_at desc))[1] parent,
               string_agg(distinct x.child, ', ') children
        from (select coalesce(nullif(lower(trim(o.email)), ''), 'order:' || o.number) fkey, trim(o.email) email, o.parent, o.created_at, bl.child
              from recon_orders o join booking_lines bl on bl.org_id = o.org_id and bl.site = o.site and bl.order_id = o.order_id
              where o.org_id = k.o and o.site = k.c and o.created_at >= since
                and coalesce(o.status, '') not in ('cancelled', 'refunded', 'failed', 'trash', 'pending', 'checkout-draft')
                and bl.day >= today and not coalesce(bl.refunded, false)) x
        group by x.fkey) g
      where not exists (select 1 from child_codes cc where cc.org_id = k.o and cc.club = k.c and cc.family_key = g.fkey and cc.sent_at is not null)
      limit 40
    loop
      if coalesce(f.email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then continue; end if;
      select cc.code into v_code from child_codes cc where cc.org_id = k.o and cc.club = k.c and cc.family_key = f.fkey;
      if v_code is null then
        loop
          v_code := welcome_new_code();
          exit when not exists (select 1 from child_codes where child_codes.code = v_code);
        end loop;
        insert into child_codes (org_id, club, family_key, code, parent_email, parent_name, child_name)
        values (k.o, k.c, f.fkey, v_code, lower(f.email), f.parent, f.children)
        on conflict (org_id, club, family_key) do nothing;
        select cc.code into v_code from child_codes cc where cc.org_id = k.o and cc.club = k.c and cc.family_key = f.fkey;
      end if;
      fams := fams || jsonb_build_array(jsonb_build_object('family_key', f.fkey, 'email', f.email, 'parent', f.parent,
        'children', f.children, 'code', v_code));
    end loop;
  end if;
  return jsonb_build_object(
    'on', coalesce((cl.details->>'welcomeAuto')::boolean, false),
    'club', jsonb_build_object('slug', cl.slug, 'name', cl.name, 'premises', cl.premises, 'website', cl.website, 'details', cl.details),
    'brand', coalesce(og.brand, 'Fun Fest'), 'business_phone', og.details->>'phone',
    'templates', coalesce(og.details->'templates', '{}'::jsonb),
    'logo', coalesce(og.details->>'logoUrl', ''), 'logo_off', coalesce(og.details->>'emailLogo', '') = 'false',
    'families', fams);
end $$;

-- The script: what it sent. p_items = [{ family_key, email, ok (bool), error }]
create or replace function welcome_done(p_key text, p_items jsonb, p_result text default null) returns void
language plpgsql security definer set search_path = public as $$
declare k record; i jsonb;
begin
  select * into k from welcome_key_club(p_key);
  if k.o is null then raise exception 'Unknown key'; end if;
  for i in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    if (i->>'ok')::boolean then
      update child_codes set sent_at = now(), parent_email = coalesce(lower(nullif(i->>'email', '')), parent_email)
      where org_id = k.o and club = k.c and family_key = i->>'family_key';
    end if;
  end loop;
  update welcome_keys set last_run = now(), last_result = left(p_result, 500) where org_id = k.o and club = k.c;
end $$;

-- the script calls these without a login (anon), so each checks the key itself
revoke all on function welcome_pending(text) from public;
revoke all on function welcome_done(text, jsonb, text) from public;
grant execute on function welcome_pending(text) to anon, authenticated;
grant execute on function welcome_done(text, jsonb, text) to anon, authenticated;
