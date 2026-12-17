-- Fun Fest Hub — migration 059: testers can start (and end) a shift from any GPS location
-- Run once in Supabase (after 058): SQL Editor → New query → paste → Run. Safe to run again.
-- staff.job_role = 'tester' skips the venue geofence in clock_in. The shift goes to the venue of the tester's rota
-- shift today, else the nearest venue, and the distance is still recorded (start_distance_m). Ending a tester's
-- shift away from the venue isn't flagged for review. Everyone else is unchanged (same as migration 019).

CREATE OR REPLACE FUNCTION public.clock_in(p_lat double precision, p_lng double precision, p_accuracy double precision, p_client_time timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  me uuid := current_staff_id();
  st sites; d double precision; t timestamptz := now();
  tz text := (select timezone from settings where id = 1 and org_id = current_org_id());
  ps uuid; ps_site uuid; e time_entries; flag text;
  tester boolean := coalesce((select job_role = 'tester' from staff where id = current_staff_id()), false);
begin
  if me is null then return json_build_object('ok', false, 'error', 'not_registered'); end if;
  if (select consent_location_at from staff where id = me) is null then
    return json_build_object('ok', false, 'error', 'no_consent'); end if;
  if exists (select 1 from time_entries where staff_id = me and actual_end is null) then
    return json_build_object('ok', false, 'error', 'already_on_shift'); end if;

  if p_client_time is not null and p_client_time < now() and p_client_time > now() - interval '12 hours' then
    t := p_client_time;
    if now() - t > interval '5 minutes' then flag := 'Submitted offline'; end if;
  end if;

  select id, site_id into ps, ps_site from planned_shifts
   where staff_id = me and shift_date = (t at time zone tz)::date;

  select s.* into st
    from sites s where s.active and s.org_id = current_org_id() order by distance_m(p_lat, p_lng, s.lat, s.lng) limit 1;
  if st.id is null then return json_build_object('ok', false, 'error', 'no_sites'); end if;
  d := distance_m(p_lat, p_lng, st.lat, st.lng);
  if d > st.geofence_radius_m then
    if not tester then
      return json_build_object('ok', false, 'error', 'outside_geofence',
                               'site', st.name, 'distance_m', round(d));
    end if;
    -- tester away from every venue: their rota venue today if they have one
    if ps_site is not null then
      select s.* into st from sites s where s.id = ps_site and s.org_id = current_org_id();
      d := distance_m(p_lat, p_lng, st.lat, st.lng);
    end if;
  end if;

  insert into time_entries (staff_id, site_id, planned_shift_id, actual_start,
                            start_lat, start_lng, start_accuracy, start_distance_m,
                            source, status, flag_reason)
  values (me, st.id, ps, t, p_lat, p_lng, p_accuracy, d, 'app',
          case when flag is null then 'open' else 'flagged' end, flag)
  returning * into e;
  return json_build_object('ok', true, 'entry', row_to_json(e), 'site', st.name);
end $function$;

CREATE OR REPLACE FUNCTION public.clock_out(p_lat double precision, p_lng double precision, p_accuracy double precision, p_client_time timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  me uuid := current_staff_id();
  e time_entries; st sites; d double precision; t timestamptz := now(); flags text[] := '{}';
  tester boolean := coalesce((select job_role = 'tester' from staff where id = current_staff_id()), false);
begin
  if me is null then return json_build_object('ok', false, 'error', 'not_registered'); end if;
  select * into e from time_entries where staff_id = me and actual_end is null;
  if e.id is null then return json_build_object('ok', false, 'error', 'not_on_shift'); end if;

  if p_client_time is not null and p_client_time < now() and p_client_time > e.actual_start then
    t := p_client_time;
    if now() - t > interval '5 minutes' then flags := flags || 'Submitted offline'; end if;
  end if;

  select * into st from sites where id = e.site_id;
  if st.id is not null and p_lat is not null then
    d := distance_m(p_lat, p_lng, st.lat, st.lng);
    if d > st.geofence_radius_m and not tester then
      flags := flags || format('Ended %s m from site', round(d));
    end if;
  elsif not tester then
    flags := flags || 'No location at end';
  end if;
  if e.flag_reason is not null then flags := e.flag_reason || flags; end if;

  update time_entries set actual_end = t, end_lat = p_lat, end_lng = p_lng,
         end_accuracy = p_accuracy, end_distance_m = d,
         status = case when array_length(flags, 1) > 0 then 'flagged' else 'closed' end,
         flag_reason = nullif(array_to_string(flags, '; '), '')
   where id = e.id returning * into e;
  return json_build_object('ok', true, 'entry', row_to_json(e));
end $function$;
