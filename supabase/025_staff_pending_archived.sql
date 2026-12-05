-- Fun Fest Timesheet — migration 025: staff statuses Pending (applying) and Archived (invite withdrawn)
-- Run once in Supabase (after 024): SQL Editor → New query → paste → Run. Safe to run again.
-- Only Invited and Active staff can sign in; Pending and Archived people are on the list but blocked, like Left.

alter table staff drop constraint if exists staff_status_check;
alter table staff add constraint staff_status_check check (status in ('pending', 'invited', 'active', 'left', 'archived'));

-- Who is signed in: invited or active staff only
create or replace function current_staff_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from staff
  where status in ('invited', 'active')
    and (auth_user_id = auth.uid()
         or (auth_user_id is null and lower(email) = lower(auth.jwt() ->> 'email')))
  order by (lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))) desc,
           (auth_user_id is not distinct from auth.uid()) desc
  limit 1
$$;

-- Creating a login (password sign-up or first Google sign-in): invited or active staff only
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare em text := lower(coalesce(event -> 'user' ->> 'email', ''));
begin
  if em <> '' and exists (select 1 from staff where lower(email) = em and status in ('invited', 'active')) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'This email is not on the Fun Fest staff list. Ask your manager to add it.'));
end $$;
