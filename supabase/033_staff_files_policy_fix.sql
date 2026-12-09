-- Fun Fest Timesheet — migration 033: fix the staff-files rules for admins
-- Run once in Supabase (after 032): SQL Editor → New query → paste → Run. Safe to run again.
--
-- In 019 the admin part of each rule compared the file's folder with storage.foldername(name) inside a
-- sub-query on staff, where `name` meant the staff member's name, not the file's. So admins couldn't
-- open, upload or delete staff files. The file's name is now spelled out as objects.name.
drop policy if exists staff_docs_read on storage.objects;
create policy staff_docs_read on storage.objects for select
  using (bucket_id = 'staff-docs' and ((storage.foldername(objects.name))[1] = current_staff_id()::text
    or (is_admin() and exists (select 1 from staff s where s.id::text = (storage.foldername(objects.name))[1] and s.org_id = current_org_id()))));
drop policy if exists staff_docs_insert on storage.objects;
create policy staff_docs_insert on storage.objects for insert
  with check (bucket_id = 'staff-docs' and ((storage.foldername(objects.name))[1] = current_staff_id()::text
    or (is_admin() and exists (select 1 from staff s where s.id::text = (storage.foldername(objects.name))[1] and s.org_id = current_org_id()))));
drop policy if exists staff_docs_delete on storage.objects;
create policy staff_docs_delete on storage.objects for delete
  using (bucket_id = 'staff-docs' and (
    (is_admin() and exists (select 1 from staff s where s.id::text = (storage.foldername(objects.name))[1] and s.org_id = current_org_id()))
    or ((storage.foldername(objects.name))[1] = current_staff_id()::text
        and exists (select 1 from staff_documents d where d.storage_path = objects.name and d.synced_at is null))));
