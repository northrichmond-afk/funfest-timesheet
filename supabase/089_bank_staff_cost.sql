-- 089: Staff costs from the bank statements on the P&L (shared/bankstaff.js, admin/pnl.js).
--  • bank_staff_rules: what an admin chose for a payee on the P&L's "Staff pay from the bank" list: counted as a staff
--    cost or not, and which club it's for (null = shared out automatically). No row = staff and HMRC count, others don't.
--    Admins only, each franchisee its own.
--  • club_booked_days(from, to): sessions booked per club and day (live orders; AM or PM 1, a whole day 2), used to share
--    a payment over the days it covers. Runs as the caller, so row-level security applies.

create table if not exists bank_staff_rules (
  org_id uuid not null default current_org_id() references orgs(id),
  payee text not null,
  counts boolean not null,
  club text,
  updated_at timestamptz not null default now(),
  primary key (org_id, payee)
);
alter table bank_staff_rules enable row level security;
drop policy if exists bank_staff_rules_admin on bank_staff_rules;
create policy bank_staff_rules_admin on bank_staff_rules for all to authenticated using ((select is_admin())) with check ((select is_admin()));
drop policy if exists bank_staff_rules_org on bank_staff_rules;
create policy bank_staff_rules_org on bank_staff_rules as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on bank_staff_rules from anon;

create or replace function club_booked_days(p_from date, p_to date)
returns table (site text, day date, sessions bigint)
language sql stable security invoker set search_path = public as $$
  select l.site, l.day, sum(case when l.slot ~* '^\s*(am|pm|morning|afternoon)' then 1 else 2 end)
  from booking_lines l
  join recon_orders o on o.org_id = l.org_id and o.site = l.site and o.order_id = l.order_id
  where l.org_id = (select current_org_id()) and l.day between p_from and p_to and not coalesce(l.refunded, false)
    and coalesce(o.status, '') not in ('cancelled', 'refunded', 'failed', 'trash', 'checkout-draft', 'pending')
  group by 1, 2;
$$;
revoke execute on function club_booked_days(date, date) from public, anon;
grant execute on function club_booked_days(date, date) to authenticated;
