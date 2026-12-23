-- 080: P&L (profit and loss) — rent per venue and classrooms used per day.
--  • sites.rent_per_day: the venue's rent per classroom per day (Setup › Business and clubs › venue › Edit).
--  • venue_rooms: classrooms used at a venue on a day (Dashboard › Rota, the Classrooms row under each day;
--    no row = 1 classroom). Admins only, each franchisee its own.
-- The P&L tab (admin/pnl.js) adds up revenue (orders spread over the days booked), staff cost (Timesheets' Paid
-- hours × hourly rate) and rent (classrooms × rent per day, on the days the club has bookings).

alter table sites add column if not exists rent_per_day numeric(10,2) check (rent_per_day is null or rent_per_day >= 0);

create table if not exists venue_rooms (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  site_id uuid not null references sites(id) on delete cascade,
  day date not null,
  classrooms numeric(4,1) not null default 1 check (classrooms >= 0 and classrooms <= 50),
  updated_at timestamptz not null default now(),
  unique (org_id, site_id, day)
);
alter table venue_rooms enable row level security;
drop policy if exists venue_rooms_admin on venue_rooms;
create policy venue_rooms_admin on venue_rooms for all to authenticated using ((select is_admin())) with check ((select is_admin()));
drop policy if exists venue_rooms_org on venue_rooms;
create policy venue_rooms_org on venue_rooms as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on venue_rooms from anon;
