-- 076: comments on a child's day on the register (Attending children › 💬 Comments), e.g. "Parent was called".
-- attendance.comments = [{at, by, text}], newest last; each new comment is written to the history (attendance_log 'comment').

alter table attendance add column if not exists comments jsonb not null default '[]'::jsonb;

-- history: same as migration 074, plus comments
create or replace function attendance_log_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare me uuid := current_staff_id(); who text;
  o attendance := case when tg_op = 'UPDATE' then old else null end;
begin
  select name into who from staff where id = me;
  -- arrived
  if new.arrived_at is not null and o.arrived_at is null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'arrived', nullif(trim(coalesce(new.dropped_off_by, '')), ''), me, who);
  elsif new.arrived_at is null and o.arrived_at is not null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'undo arrived', me, who);
  end if;
  -- departed (collected)
  if new.departed_at is not null and o.departed_at is null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'departed', nullif(trim(coalesce(new.collected_by, '')), ''), me, who);
  elsif new.departed_at is null and o.departed_at is not null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'undo departed', me, who);
  end if;
  -- absent
  if new.absent_at is not null and o.absent_at is null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'absent', nullif(trim(coalesce(new.absent_note, '')), ''), me, who);
  elsif new.absent_at is null and o.absent_at is not null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'not absent', me, who);
  elsif new.absent_at is not null and new.absent_note is distinct from o.absent_note then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'absent note', nullif(trim(coalesce(new.absent_note, '')), ''), me, who);
  end if;
  -- temporarily signed out (e.g. a doctor's appointment) and back again (migration 071)
  if new.out_at is not null and o.out_at is null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'out for now',
      nullif(concat_ws(' · ', nullif(trim(coalesce(new.out_reason, '')), ''), case when nullif(trim(coalesce(new.out_by, '')), '') is not null then 'with ' || trim(new.out_by) end), ''), me, who);
  elsif new.out_at is null and o.out_at is not null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'back',
      nullif(trim(coalesce(new.outs -> -1 ->> 'back_by', '')), ''), me, who);
  end if;
  -- medicine handed in at drop-off / given back at collection (migration 074)
  if new.medicine_in_at is not null and o.medicine_in_at is null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'medicine handed in', new.medicine, me, who);
  end if;
  if new.medicine_returned_at is not null and o.medicine_returned_at is null then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    values (new.org_id, new.club, new.day, new.child_key, new.child_name, 'medicine returned',
      nullif(concat_ws(' · ', new.medicine, case when nullif(trim(coalesce(new.medicine_returned_to, '')), '') is not null then 'to ' || trim(new.medicine_returned_to) end), ''), me, who);
  end if;
  -- comments added on the register (migration 076): one history line per new comment
  if jsonb_array_length(coalesce(new.comments, '[]'::jsonb)) > jsonb_array_length(coalesce(o.comments, '[]'::jsonb)) then
    insert into attendance_log (org_id, club, day, child_key, child_name, action, detail, by_staff, by_name)
    select new.org_id, new.club, new.day, new.child_key, new.child_name, 'comment', c ->> 'text', me, who
    from jsonb_array_elements(new.comments) with ordinality as x(c, i)
    where x.i > jsonb_array_length(coalesce(o.comments, '[]'::jsonb));
  end if;
  return new;
end $$;
