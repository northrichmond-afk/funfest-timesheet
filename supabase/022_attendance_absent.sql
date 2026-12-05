-- Attending children: mark a booked child as absent, with a note
alter table attendance add column if not exists absent_at timestamptz;
alter table attendance add column if not exists absent_note text;
