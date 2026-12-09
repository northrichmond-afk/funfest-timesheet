-- Fun Fest Timesheet — migration 031: staff-to-children ratios (Admin › Settings), used on the rota
-- Run once in Supabase (after 030): SQL Editor → New query → paste → Run. Safe to run again.
-- One staff member per this many children, per age group. Each franchisee has its own settings row.
alter table settings add column if not exists ratio_3_4 integer not null default 8 check (ratio_3_4 > 0);
alter table settings add column if not exists ratio_5_12 integer not null default 12 check (ratio_5_12 > 0);
