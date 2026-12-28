-- The private page at /Personal/: its own Supabase project, NOT the Fun Fest Hub one.
-- Run once in the private project: SQL Editor → New query → paste → Run. Safe to run again.
--
-- Only the people in personal_access can read or save anything here. The emails are added by hand in the
-- SQL editor, never in this file (the repo is public):
--   insert into public.personal_access (email) values ('someone@example.com') on conflict do nothing;
--
-- The sign-in must be Google, with that same address: a password account made in someone's name doesn't count.

do $$ begin
  if to_regclass('public.staff') is not null then
    raise exception 'This is the Fun Fest Hub database. Open the private project and run it there.';
  end if;
end $$;

create table if not exists public.personal_access (
  email text primary key check (email = lower(email))
);
alter table public.personal_access enable row level security;   -- no policies: the app can't read or change the list
revoke all on public.personal_access from public, anon, authenticated;

create or replace function public.is_personal_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from auth.users u
      join public.personal_access a on a.email = lower(u.email)
      join auth.identities i on i.user_id = u.id and i.provider = 'google'
                            and lower(i.identity_data ->> 'email') = a.email
     where u.id = auth.uid()
       and u.email_confirmed_at is not null
       and coalesce(auth.jwt() -> 'amr', '[]'::jsonb) @> '[{"method":"oauth"}]'::jsonb)
$$;
revoke all on function public.is_personal_user() from public, anon;
grant execute on function public.is_personal_user() to authenticated;

create table if not exists public.personal_pages (
  id text primary key check (id = 'cashflow'),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.personal_pages enable row level security;
revoke all on public.personal_pages from public, anon, authenticated;
grant select, insert, update on public.personal_pages to authenticated;

drop policy if exists personal_pages_read on public.personal_pages;
create policy personal_pages_read on public.personal_pages for select to authenticated using ((select public.is_personal_user()));
drop policy if exists personal_pages_add on public.personal_pages;
create policy personal_pages_add on public.personal_pages for insert to authenticated with check ((select public.is_personal_user()));
drop policy if exists personal_pages_change on public.personal_pages;
create policy personal_pages_change on public.personal_pages for update to authenticated
  using ((select public.is_personal_user())) with check ((select public.is_personal_user()));

create or replace function public.personal_pages_stamp() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.jwt() ->> 'email';
  return new;
end $$;
drop trigger if exists personal_pages_stamp on public.personal_pages;
create trigger personal_pages_stamp before insert or update on public.personal_pages
  for each row execute function public.personal_pages_stamp();
