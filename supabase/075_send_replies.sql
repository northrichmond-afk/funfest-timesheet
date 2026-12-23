-- Fun Fest Hub — migration 075: SEND / medical details from parents' emails (needs 074)
-- Run once in Supabase (after 074). Safe to run again. The club's SEND Apps Script (Setup › Email › Automatic
-- emails) must be pasted again afterwards: it now also reads replies from parents who were asked for details.
-- * send_parents_waiting(key): the parents asked for SEND details in the last 60 days (to look for their emails).
-- * send_reply_save(key, msg_id, from, subject, text, received_at): keeps the email once (send_replies), marks the
--   parent's SEND children as received, adds the text to their SEND details, and adds it to each child's record
--   (child_details: send notes, and medical notes when it mentions allergies / medicine), source 'email'.

create table if not exists send_replies (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  msg_id text not null,
  parent_email text not null,
  subject text,
  body text,
  received_at timestamptz,
  children text[],
  saved_at timestamptz not null default now(),
  unique (org_id, msg_id)
);
alter table send_replies enable row level security;
drop policy if exists send_replies_admin on send_replies;
create policy send_replies_admin on send_replies for select to authenticated using ((select is_admin()));
drop policy if exists send_replies_org on send_replies;
create policy send_replies_org on send_replies as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));

create or replace function send_parents_waiting(p_key text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o uuid := send_org_for_key(p_key);
begin
  if o is null then raise exception 'Unknown key'; end if;
  return coalesce((select jsonb_agg(distinct parent_email) from send_children
    where org_id = o and status <> 'not needed' and coalesce(requested_at, created_at) > now() - interval '60 days'), '[]'::jsonb);
end $$;

create or replace function send_reply_save(p_key text, p_msg_id text, p_from text, p_subject text, p_text text, p_received_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o uuid := send_org_for_key(p_key); em text := lower(btrim(coalesce(p_from, ''))); txt text := btrim(coalesce(p_text, ''));
  c record; kids text[] := '{}'; ck text; stamp text; medical boolean;
begin
  if o is null then raise exception 'Unknown key'; end if;
  if p_msg_id is null or txt = '' or em = '' then return jsonb_build_object('saved', false, 'reason', 'empty'); end if;
  if exists (select 1 from send_replies where org_id = o and msg_id = p_msg_id) then return jsonb_build_object('saved', false, 'reason', 'already'); end if;
  if not exists (select 1 from send_children where org_id = o and parent_email = em) then return jsonb_build_object('saved', false, 'reason', 'not a SEND parent'); end if;
  txt := left(txt, 4000);
  stamp := 'Email ' || to_char(coalesce(p_received_at, now()) at time zone 'Europe/London', 'DD/MM/YYYY') || ': ';
  medical := txt ~* '(allerg|epi ?pen|anaphyla|asthma|inhaler|medic|diabet|insulin|epilep|seizure|eczema|nut|intoleran)';
  for c in select * from send_children where org_id = o and parent_email = em and status <> 'not needed' loop
    kids := kids || c.child_name;
    update send_children set status = 'received', details = concat_ws(E'\n\n', nullif(details, ''), stamp || txt), updated_at = now() where id = c.id;
    -- the child's record at their club, keyed like the bookings (booking child id, else the name)
    ck := coalesce((select nullif(bl.child_id, '') from booking_lines bl join recon_orders ro on ro.org_id = bl.org_id and ro.site = bl.site and ro.order_id = bl.order_id
                     where bl.org_id = o and bl.site = c.last_site and coalesce(ro.number::text, ro.order_id::text) = c.last_order
                       and lower(regexp_replace(btrim(bl.child), '\s+', ' ', 'g')) = c.child_key limit 1), c.child_key);
    if c.last_site is not null then
      insert into child_details (org_id, club, child_key, child_name, send_notes, send_source, medical_notes, medical_source, notes_updated_at, updated_at, updated_by)
      values (o, c.last_site, ck, c.child_name, stamp || txt, 'email', case when medical then stamp || txt end, case when medical then 'email' end, now(), now(), 'parent email')
      on conflict (org_id, club, child_key) do update set
        send_notes = concat_ws(E'\n\n', nullif(child_details.send_notes, ''), excluded.send_notes),
        send_source = coalesce(child_details.send_source, 'email'),
        medical_notes = case when medical then concat_ws(E'\n\n', nullif(child_details.medical_notes, ''), excluded.medical_notes) else child_details.medical_notes end,
        medical_source = case when medical then coalesce(child_details.medical_source, 'email') else child_details.medical_source end,
        notes_updated_at = now();
    end if;
  end loop;
  insert into send_replies (org_id, msg_id, parent_email, subject, body, received_at, children)
  values (o, p_msg_id, em, left(p_subject, 300), txt, p_received_at, kids);
  return jsonb_build_object('saved', true, 'children', to_jsonb(kids));
end $$;

revoke all on function send_parents_waiting(text) from public;
revoke all on function send_reply_save(text, text, text, text, text, timestamptz) from public;
grant execute on function send_parents_waiting(text) to anon, authenticated;
grant execute on function send_reply_save(text, text, text, text, text, timestamptz) to anon, authenticated;
