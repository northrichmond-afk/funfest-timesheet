-- Fun Fest Hub — migration 081: the super user (troubleshooting across every franchisee and club)
-- Run once in Supabase (after 080): SQL Editor → New query → paste → Run. Safe to run again.
--
-- One person, by a fixed, verified login email (below), can open any franchisee's admin pages to look into
-- problems. Nobody else can: being an admin or the platform owner gives no access to other franchisees' data.
--
-- How: the super user has one staff row (is_super = true, Admin). Every row-level security rule already
-- follows that row's franchisee (current_org_id()), so switching franchisee moves the row
-- (super_switch_org), and they then see that franchisee exactly as its own admin does, all its clubs included.
-- Every switch is written to super_access_log, which can't be changed or deleted. The row is hidden from
-- staff lists and only the super user can change it.

alter table staff add column if not exists is_super boolean not null default false;
select set_config('ff.super_switch', 'on', true);   -- lets this script set up the row on a re-run

-- The super user: this login email, confirmed by Supabase (Google sign-in or a verified email).
create or replace function is_super_user() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from auth.users u
                 where u.id = auth.uid() and lower(u.email) = 'karuna.mukunthan@gmail.com' and u.email_confirmed_at is not null)
$$;

-- the staff row, created in the first franchisee if missing
insert into staff (name, email, role, job_role, status, is_super, org_id)
select 'Super user (support)', 'karuna.mukunthan@gmail.com', 'admin', 'admin', 'active', true, '00000000-0000-0000-0000-00000000f001'
where not exists (select 1 from staff where lower(email) = 'karuna.mukunthan@gmail.com');
update staff set is_super = true, role = 'admin', job_role = 'admin', status = 'active', name = 'Super user (support)', site_ids = '{}', default_site_id = null
 where lower(email) = 'karuna.mukunthan@gmail.com';

-- every franchisee's name for the picker (the super user only; others keep their own row from orgs_read)
drop policy if exists orgs_super on orgs;
create policy orgs_super on orgs for select using ((select is_super_user()));

create table if not exists super_access_log (
  id bigserial primary key,
  email text not null,
  from_org uuid,
  to_org uuid not null references orgs(id) on delete cascade,
  at timestamptz not null default now()
);
alter table super_access_log enable row level security;
drop policy if exists super_access_log_read on super_access_log;
-- the super user sees all of it; each franchisee's admins see the visits to their business
create policy super_access_log_read on super_access_log for select
  using ((select is_super_user()) or (to_org = (select current_org_id()) and (select is_admin())));
create or replace function super_access_log_guard() returns trigger language plpgsql as $$
begin raise exception 'The super user access log can''t be changed or deleted'; end $$;
drop trigger if exists super_access_log_guard on super_access_log;
create trigger super_access_log_guard before update or delete on super_access_log for each row execute function super_access_log_guard();

-- only the super user's own switch can touch the super row, and nobody can make another row super
create or replace function staff_super_guard() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('ff.super_switch', true), '') = 'on' then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if old.is_super then raise exception 'The super user can''t be deleted here'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' and new.is_super then raise exception 'Only the super user switch can add the super user'; end if;
  if tg_op = 'UPDATE' and (old.is_super or new.is_super)
     and (row(new.*) is distinct from row(old.*)) and not is_super_user() then
    raise exception 'Only the super user can change their own staff record';
  end if;
  return new;
end $$;
drop trigger if exists staff_super_guard on staff;
create trigger staff_super_guard before insert or update or delete on staff for each row execute function staff_super_guard();

-- open a franchisee: moves the super row there (Admin, active) and logs it
create or replace function super_switch_org(p_org uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare cur uuid;
begin
  if not is_super_user() then raise exception 'Only the super user can do this'; end if;
  if not exists (select 1 from orgs where id = p_org) then raise exception 'No such franchisee'; end if;
  select org_id into cur from staff where is_super limit 1;
  perform set_config('ff.super_switch', 'on', true);
  update staff set org_id = p_org, role = 'admin', job_role = 'admin', status = 'active',
         email = 'karuna.mukunthan@gmail.com', auth_user_id = auth.uid(), site_ids = '{}', default_site_id = null
   where is_super;
  perform set_config('ff.super_switch', 'off', true);
  if cur is distinct from p_org then
    insert into super_access_log (email, from_org, to_org) values (auth.jwt() ->> 'email', cur, p_org);
  end if;
  return p_org;
end $$;
revoke all on function super_switch_org(uuid) from public, anon;
grant execute on function super_switch_org(uuid) to authenticated;
grant execute on function is_super_user() to authenticated;

-- limited-mode staff name lists leave the super user out
create or replace view staff_names as
  select s.id, s.name, s.role, s.job_role, s.status, s.site_ids, s.default_site_id
  from staff s
  where s.org_id = current_org_id() and not s.is_super
    and (is_admin() or ((has_admin_area('reports') or has_admin_area('payments') or has_admin_area('invoices') or has_admin_area('info'))
         and (s.role = 'admin' or s.default_site_id = any(my_club_site_ids()) or s.site_ids && my_club_site_ids())));
revoke all on staff_names from anon;
grant select on staff_names to authenticated;

-- The Franchisees menu (setting up franchisees, the onboarding report) is the super user's alone now:
-- "platform owner" means the super user, and the old platform_owners list no longer counts.
create or replace function is_platform_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select is_super_user()
$$;
