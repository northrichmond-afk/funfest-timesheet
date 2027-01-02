-- Fun Fest Hub — migration 105: activities and their risk assessments
-- Run once in Supabase (after 104): SQL Editor → New query → paste → Run. Safe to run again.
--  • activities: every activity's name, once each, from head office's list (the same for every franchisee; read only).
--    activities_add_booked() adds names that only the caller's own bookings have.
--  • risk_forms: each risk assessment (a file) with the activities and clubs it's for and its review date. Admins only.
--    A newer file makes a new row; the one it replaces stays, with archived_at.
--  • The files are in the private storage bucket risk-forms, under <org id>/.

create table if not exists activities (
  id bigint generated always as identity primary key,
  name text not null,
  source text not null default 'head office',   -- or 'bookings'
  added_at timestamptz not null default now()
);
create unique index if not exists activities_name on activities (lower(name));
alter table activities enable row level security;
drop policy if exists activities_read on activities;
create policy activities_read on activities for select to authenticated using ((select is_admin()));
revoke all on activities from anon, authenticated;
grant select on activities to authenticated;

insert into activities (name) values
  ('999:What''s Your Emergency?'), ('Adaptive Gaming'), ('After School Club'), ('After School Club with Meal'), ('Animaltastic'),
  ('Archery'), ('Around The World'), ('Around The World ASC'), ('Around the World (Nursery - Yr2)'), ('Around the World (Yrs 3-6)'),
  ('Athletics'), ('Autumn Gardens'), ('Axe Throwing'), ('BLING!'), ('Badminton'),
  ('Barmy Origami'), ('Barmy Origami (Nursery-Yr2)'), ('Barmy Origami ASC'), ('Basketball'), ('Beauty School'),
  ('Bench Ball'), ('Beyond Blocks'), ('Billericay''s Got Talent'), ('Board Games & Puzzles (Nursery-Yr2)'), ('Bonkers Bingo!'),
  ('Bounce'), ('Bounce Bambinos'), ('Brainiacs'), ('Breakfast Club'), ('Breakfast Club BSC'),
  ('Chain Reaction'), ('Cheerleading'), ('Christmas Party'), ('Circus Training'), ('ComputerXplorers'),
  ('Crafty Creations'), ('Crafty Creations ASC'), ('Crazy Golf'), ('Creation Zone'), ('Creative Cooks'),
  ('Creative Cooks (Nursery-Yr2)'), ('Creative Cooks ASC'), ('Cricket Club'), ('Cross Country (Yrs 3-6)'), ('Cupcake Heaven'),
  ('Cupcake Heaven 15:00-16:30'), ('Dance & Movement'), ('Dance And Move 15:00-16:30'), ('Dance Nation'), ('Dance and Move ASC'),
  ('Dodgeball'), ('Dodgeball (Yrs 3-6)'), ('Dodgeball 15:00-16:30'), ('Down in the Jungle'), ('Dream Makers'),
  ('Dynamic Dinosaurs'), ('Early Bird ASC 15:00-16:00'), ('Easter Egg Hunt'), ('Easter Gardens'), ('Easter Party'),
  ('End of Summer Party'), ('End of Summer Party Day'), ('End of Term Party 15:00-16:30'), ('End of Term Party ASC'), ('Escape Room'),
  ('Escape Room (Yrs 3-6)'), ('Extra Time ASC'), ('Extra Time ASC 16:30-17:45'), ('Extreme Robots'), ('Falconry'),
  ('Fashion Design'), ('Football Camp'), ('Football Fun Factory'), ('Freestyle Football'), ('Friday Finale'),
  ('Friday Finale and Waterfight'), ('Fun Day Friday'), ('Fun Day Friday & Assault Course'), ('Fun Day Friday & Ball Pit'), ('Fun Day Friday & Disco Dome'),
  ('Fun Day Friday & Giant Slide'), ('Fun Day Friday & Gladiators'), ('Fun Day Friday & Water fight'), ('Fun Day Friday - Bikes & Scooters'), ('Fun Fest Boot Camp (Nursery-Yr2)'),
  ('Fun Fest Boot Camp (Yrs 3-6)'), ('Fun Fest Bootcamp'), ('Fun Fest Bootcamp 15:00-16:30'), ('Fun Fest Bootcamp ASC'), ('Fun Fest Platinum Party'),
  ('Fun Fest Summer Bake Off'), ('Fun Fest''s Got Talent'), ('Fun Festival'), ('Fun Festival 15:00-16:30'), ('Fun Fit'),
  ('Go Karting'), ('Great Outdoors'), ('Great Outdoors (Nursery-Yr2)'), ('Great Outdoors (Yrs 3-6)'), ('Great Outdoors 15:00-16:30'),
  ('Great Outdoors ASC'), ('Gymnastics (Yrs 1&2)'), ('Gymtastic'), ('Halloween Crafty Creations'), ('Halloween Messy Mayhem'),
  ('Halloween Party'), ('Harrow''s Got Talent'), ('Harry Potter Experience'), ('Hockey'), ('Horrible Histories'),
  ('Im a Kid, get me out of here...'), ('Imagineering'), ('Imagineering (Nursery - Yr2)'), ('Imagineering 15:00-16:30'), ('Imagineering ASC'),
  ('Insane Inventions'), ('Insane Inventions 15:00-16:30'), ('Insane Inventions ASC'), ('Jack O'' Lanterns'), ('Jewellery Making'),
  ('Jewellery Making (Nursery-Yr6)'), ('Jewellery Making 15:00-16:30'), ('Jewellery Making ASC'), ('Kids Lingo'), ('Kinball'),
  ('Kinball 15:00-16:30'), ('Lamda (Yrs 1&2)'), ('Lamda (Yrs 3&4)'), ('Lamda (Yrs 5&6)'), ('Laser Quest 6+'),
  ('Late Prep (Nursery-Yr6)'), ('Late Supervision Friday 17:45-18:00'), ('Late Supervision Monday 17:45-18:00'), ('Late Supervision Thursday 17:45-18:00'), ('Late Supervision Tuesday 17:45-18:00'),
  ('Late Supervision Wednesday 17:45-18:00'), ('Lego Adventures'), ('Lego Adventures (Nursery - Yr2)'), ('Lego Adventures (Nursery-Yr6)'), ('Lego Adventures (Yrs 3-6)'),
  ('Lego Adventures 15:00-16:30'), ('Lego Adventures ASC'), ('Lego Creation'), ('Lichfield''s Got Talent'), ('Lights, Camera, Action'),
  ('Lights, Camera, Action (Nursery-Yr6)'), ('Lights, Camera, Action 15:00-16:30'), ('Lights, Camera, Action ASC'), ('Little Stars'), ('Mad About Science'),
  ('Mad About Science (Yrs 3-4)'), ('Magic'), ('Magical Unicorns'), ('Martial Arts'), ('Master Chef'),
  ('Meet an Olympian'), ('Messy Mayhem'), ('Messy Mayhem (Nursery-Yr2)'), ('Messy Mayhem 15:00-16:30'), ('Messy Mayhem ASC'),
  ('Mini Olympics'), ('Mini Olympics (Nursery - Yr2)'), ('Mini Olympics (Yrs 3-6)'), ('Mini Olympics 15:00-16:30'), ('Minute to Win it!'),
  ('Mission Impossible'), ('Mission Impossible (Nursery-Yr6)'), ('Mission Impossible 15:00-16:30'), ('Mission Impossible ASC'), ('Movie Magic'),
  ('Music Maestros'), ('Mystical Creatures'), ('Nailed it!'), ('Nerf Challenge'), ('Nerf Challenge & Water Fight'),
  ('Nerf Challenge (Nursery-Yr6)'), ('Nerf Challenge 15:00-16:30'), ('Nerf Challenge ASC'), ('Netball (Yrs 3&4)'), ('Netball (Yrs 3-6)'),
  ('Olympic Challenge'), ('Orpington''s Got Talent'), ('Picture Perfect'), ('Picture Perfect (Nursery-Yr6)'), ('Picture Perfect 15:00-16:30'),
  ('Picture Perfect ASC'), ('Picturesque Painting'), ('Picturesque Painting (Yrs 3-6)'), ('Picturesque Painting 15:00-16:30'), ('Playful Painting'),
  ('Playful Painting (Nursery-Yr2)'), ('Playful Painting 15:00-16:30'), ('Pool Party'), ('Pottery'), ('Pottery (Nursery-Yr2)'),
  ('Pottery (yrs 3-6)'), ('Puppet Making'), ('Puppet Making (Nursery-Yr4)'), ('Puppet Making 15:00-16:30'), ('Puppet Making ASC'),
  ('Roots and Shoots'), ('Rounders'), ('Rounders (Yrs 3-6)'), ('Sand Fest'), ('Scavenger Hunt'),
  ('Scavenger Hunt 15:00-16:30'), ('Shapeshifters'), ('Shiver me Timbers'), ('Silent Disco'), ('Skateboard Skills'),
  ('Slime Studio'), ('Smelly Mayhem'), ('Spa Experience'), ('Space Cadets'), ('Splash Attack'),
  ('Sports Action'), ('Sports Action (Nursery-Yr2)'), ('Sports Action (Yrs 3-6)'), ('Sports Action 15:00-16:30'), ('Sports Action ASC'),
  ('Spring Gardens'), ('Spring Gardens (Nursery - Yr2)'), ('Spring Gardens 15:00-16:30'), ('Stagecoach'), ('Sticky Fingers'),
  ('Street Dance (Yrs 3&4)'), ('Street Dance (Yrs 5-6)'), ('Sublime Slime'), ('Summer Gardens'), ('Sumo Wrestling'),
  ('Superhero Squad'), ('Superhero Squad 15:00-16:30'), ('Superhero Squad ASC'), ('Superheroes and Princesses'), ('Swim'),
  ('Taekwondo (Yrs 1-2)'), ('Taekwondo (Yrs 1-6)'), ('Tag Rugby'), ('Tennis Club'), ('Tennis Club 15:00-16:30'),
  ('The Apprentice'), ('The Chase'), ('The Experiment Hub'), ('The Kube'), ('Track & Field'),
  ('Track and Field (Nursery-Yr6)'), ('Trailblazers'), ('Treasure Quest'), ('Ultimate Frisbee'), ('Under the Sea'),
  ('Wacky Races'), ('Wacky Races (Nursery-Yr6)'), ('Wacky Races 15:00-16:30'), ('Wacky Races ASC'), ('WhoDunnit?'),
  ('Winter Gardens'), ('Witches, Wizards & Ghouls'), ('Yoga & Mindfulness'), ('Yoga And Mindfulness ASC'), ('Yoga and Mindfulness (Nursery-Yr2)'),
  ('Yoga and Mindfulness 15:00-16:30'), ('Zorb Football')
on conflict do nothing;

create or replace function activities_add_booked() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  insert into activities (name, source)
    select min(trim(activity)), 'bookings' from booking_lines
    where org_id = current_org_id() and trim(coalesce(activity, '')) <> '' and length(activity) <= 120
    group by lower(trim(activity))
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function activities_add_booked() from public, anon;
grant execute on function activities_add_booked() to authenticated;

create table if not exists risk_forms (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default current_org_id() references orgs(id),
  title text not null,
  activities text[] not null default '{}',      -- names; matched without the age group / time in them (shared/risk.js)
  clubs text[],                                 -- club slugs; null = every club
  every_day boolean not null default false,     -- e.g. the site risk assessment: shown on every day
  review_on date,
  path text not null,
  file_name text not null,
  uploaded_at timestamptz not null default now(),
  uploaded_by text,
  archived_at timestamptz                       -- replaced by a newer file, or taken off
);
create index if not exists risk_forms_org on risk_forms (org_id) where archived_at is null;
alter table risk_forms enable row level security;
drop policy if exists risk_forms_admin on risk_forms;
create policy risk_forms_admin on risk_forms for all to authenticated using ((select is_admin())) with check ((select is_admin()));
drop policy if exists risk_forms_org on risk_forms;
create policy risk_forms_org on risk_forms as restrictive for all to authenticated
  using (org_id = (select current_org_id())) with check (org_id = (select current_org_id()));
revoke all on risk_forms from anon, authenticated;
grant select, insert, update on risk_forms to authenticated;   -- never deleted: a form taken off is kept (archived_at)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('risk-forms', 'risk-forms', false, 15728640, array['application/pdf', 'image/jpeg', 'image/png',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists risk_forms_file_read on storage.objects;
create policy risk_forms_file_read on storage.objects for select
  using (bucket_id = 'risk-forms' and is_admin() and (storage.foldername(objects.name))[1] = current_org_id()::text);
drop policy if exists risk_forms_file_insert on storage.objects;
create policy risk_forms_file_insert on storage.objects for insert
  with check (bucket_id = 'risk-forms' and is_admin() and (storage.foldername(objects.name))[1] = current_org_id()::text);

notify pgrst, 'reload schema';
