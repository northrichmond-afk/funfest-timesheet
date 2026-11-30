-- Which venues each member of staff works at (ticked on the rota). Starts as their default venue.
alter table staff add column if not exists site_ids uuid[] not null default '{}';
update staff set site_ids = array[default_site_id]
 where default_site_id is not null and site_ids = '{}';
