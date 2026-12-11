-- Fun Fest Hub — migration 039: each franchisee's logo (Setup › Logo), shown at the top of the emails the app sends
-- Run once in Supabase (after 038): SQL Editor → New query → paste → Run. Safe to run again.
-- A public bucket "brand": anyone can see a logo by its link (email programs must load it), but only a
-- franchisee's admins can add, change or delete files, and only in the folder named after their franchisee.
insert into storage.buckets (id, name, public) values ('brand', 'brand', true)
  on conflict (id) do update set public = true;

drop policy if exists brand_read on storage.objects;
create policy brand_read on storage.objects for select
  using (bucket_id = 'brand' and is_admin() and (storage.foldername(objects.name))[1] = current_org_id()::text);
drop policy if exists brand_insert on storage.objects;
create policy brand_insert on storage.objects for insert
  with check (bucket_id = 'brand' and is_admin() and (storage.foldername(objects.name))[1] = current_org_id()::text);
drop policy if exists brand_update on storage.objects;
create policy brand_update on storage.objects for update
  using (bucket_id = 'brand' and is_admin() and (storage.foldername(objects.name))[1] = current_org_id()::text)
  with check (bucket_id = 'brand' and is_admin() and (storage.foldername(objects.name))[1] = current_org_id()::text);
drop policy if exists brand_delete on storage.objects;
create policy brand_delete on storage.objects for delete
  using (bucket_id = 'brand' and is_admin() and (storage.foldername(objects.name))[1] = current_org_id()::text);
