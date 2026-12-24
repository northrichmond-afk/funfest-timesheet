-- Fun Fest Hub — migration 086: security checks once per query, and indexes for shifts by date
-- Run once in Supabase (after 085): SQL Editor → New query → paste → Run. Safe to run again.
-- Who can see what doesn't change. These policies called is_admin() / current_staff_id() for every row; inside
-- (select …) Postgres works them out once per query, as migration 053 did for the payments tables. Only the USING
-- part (reading rows) is reworded; the checks on saving stay as they were.

alter policy staff_admin on staff using ((select is_admin()));
alter policy staff_read on staff using (id = (select current_staff_id()) or (select is_admin()));
alter policy docs_read on staff_documents using (staff_id = (select current_staff_id()) or (select is_admin()));
alter policy profiles_read on staff_profiles using (staff_id = (select current_staff_id()) or (select is_admin()));
alter policy entries_read on time_entries using (staff_id = (select current_staff_id()) or (select is_admin()));
alter policy shifts_admin on planned_shifts using ((select is_admin()));
alter policy shifts_read on planned_shifts using (staff_id = (select current_staff_id()) or (select is_admin()));
alter policy attendance_admin on attendance using ((select is_admin()));
alter policy accidents_read on accident_reports using (reported_by = (select current_staff_id()) or (select is_admin()));
alter policy adj_read on adjustments using ((select is_admin()));
alter policy suitability_read on suitability_declarations using (staff_id = (select current_staff_id()) or (select is_admin()));

-- Timesheets, reports and the rota read a date range for the whole franchisee
create index if not exists time_entries_org_start_idx on time_entries (org_id, actual_start);
create index if not exists planned_shifts_org_date_idx on planned_shifts (org_id, shift_date);
