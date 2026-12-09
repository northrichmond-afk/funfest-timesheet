-- Fun Fest Timesheet — migration 032: three age groups on the rota (3-4, 5-7, 8-12)
-- Run once in Supabase (after 031): SQL Editor → New query → paste → Run. Safe to run again.
-- 5-12 is split into 5-7 and 8-12; both start at 12 children per staff member.
-- (ratio_5_12 from 031 is no longer used.)
alter table settings add column if not exists ratio_5_7 integer not null default 12 check (ratio_5_7 > 0);
alter table settings add column if not exists ratio_8_12 integer not null default 12 check (ratio_8_12 > 0);
