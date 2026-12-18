-- =========================================================================
-- Admin console: read-only additions
-- Runs after 20261216000000_user_management.sql.
--
-- Nothing here changes what existing callers see or can do:
--   * admin_appointments / admin_appointment_counts: the Appointments screen
--     (Today / Upcoming / Past, status pills with counts, search), including
--     people waiting on a session's waitlist.
--   * admin_patient_directory: the Patients screen (visits, no-shows, last
--     visit per account).
--   * admin_roster_staff: the Roster staff table (doctors and admins, sign-in
--     email, sessions this week).
--   * admin_session_cancellations: per cancelled session, how many bookings
--     were cancelled and how many patients were told.
--   * visit_report gains attendance, places filled, session counts and
--     specialty, and leaves out cancelled sessions (every existing field is
--     kept).
--   * clinic_sessions gains series metadata (series_id, series_weekdays,
--     series_weeks), set by create_clinic_sessions for repeating sessions
--     created from now on; clinic_session_availability exposes it.
--
-- Admin RPCs follow admin_list_users: table-returning functions raise 42501
-- for non-admins, JSON-returning ones return {success:false, code}.
--
-- Idempotent: safe to re-run.
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. Session series metadata
-- -------------------------------------------------------------------------
-- A repeating set of sessions made by one create_clinic_sessions call (more
-- than one week, or more than one weekday) shares a series_id and records
-- the rule it was made with. One-off sessions, and sessions created before
-- this migration, have all three null.
alter table public.clinic_sessions add column if not exists series_id uuid;
alter table public.clinic_sessions add column if not exists series_weekdays smallint[];
alter table public.clinic_sessions add column if not exists series_weeks smallint;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clinic_sessions_series_consistent') then
    alter table public.clinic_sessions
      add constraint clinic_sessions_series_consistent check (
        (series_id is null) = (series_weekdays is null)
        and (series_id is null) = (series_weeks is null)
      );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'clinic_sessions_series_rule') then
    alter table public.clinic_sessions
      add constraint clinic_sessions_series_rule check (
        series_weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
        and cardinality(series_weekdays) between 1 and 7
        and series_weeks between 1 and 26
      );
  end if;
end;
$$;

create index if not exists clinic_sessions_series_idx
  on public.clinic_sessions (series_id) where series_id is not null;

-- Same signature and body as 20261128000200_session_room.sql, plus the series
-- fields (and 'series_id' in the result).
create or replace function public.create_clinic_sessions(
  p_doctor_id uuid,
  p_first_date date,
  p_weeks int,
  p_weekdays int[],
  p_start_time time,
  p_end_time time,
  p_capacity int,
  p_room text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamp := public.hospital_now();
  v_room text := nullif(trim(coalesce(p_room, '')), '');
  v_date date;
  v_created int := 0;
  v_skipped int := 0;
  v_weekdays smallint[];
  v_series uuid;
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'code', 'NOT_AUTHENTICATED');
  end if;
  perform public.assert_active_caller();

  if not public.can_manage_doctor_sessions(p_doctor_id) then
    return jsonb_build_object('success', false, 'code', 'FORBIDDEN');
  end if;
  if not exists (select 1 from public.doctors d where d.id = p_doctor_id) then
    return jsonb_build_object('success', false, 'code', 'NOT_FOUND');
  end if;

  if p_first_date is null or p_start_time is null or p_end_time is null
     or p_weeks is null or p_weeks not between 1 and 26
     or p_capacity is null or p_capacity not between 1 and 200
     or p_end_time <= p_start_time
     or p_weekdays is null or cardinality(p_weekdays) = 0
     or exists (select 1 from unnest(p_weekdays) w where w not between 0 and 6)
     or p_first_date < v_now::date
     or char_length(coalesce(v_room, '')) > 40 then
    return jsonb_build_object('success', false, 'code', 'INVALID_INPUT');
  end if;

  -- After validation: the weekdays are known to fit a smallint.
  select array_agg(distinct w order by w)::smallint[] into v_weekdays
  from unnest(p_weekdays) w;
  if p_weeks > 1 or cardinality(v_weekdays) > 1 then
    v_series := gen_random_uuid();
  end if;

  for v_date in
    select d::date
    from generate_series(
      p_first_date,
      p_first_date + (p_weeks * 7 - 1),
      interval '1 day'
    ) d
    where extract(dow from d)::int = any (p_weekdays)
    order by 1
  loop
    if (v_date + p_end_time) <= v_now
       or exists (
         select 1 from public.clinic_sessions s
         where s.doctor_id = p_doctor_id
           and s.session_date = v_date
           and s.status = 'scheduled'
           and s.start_time < p_end_time
           and s.end_time > p_start_time
       ) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    insert into public.clinic_sessions (
      doctor_id, session_date, start_time, end_time, capacity, room, created_by,
      series_id, series_weekdays, series_weeks
    )
    values (
      p_doctor_id, v_date, p_start_time, p_end_time, p_capacity, v_room, v_uid,
      v_series,
      case when v_series is not null then v_weekdays end,
      case when v_series is not null then p_weeks end
    );
    v_created := v_created + 1;
  end loop;

  return jsonb_build_object(
    'success', true, 'created', v_created, 'skipped', v_skipped,
    'series_id', case when v_created > 0 then v_series end
  );
end;
$$;

revoke execute on function public.create_clinic_sessions(uuid, date, int, int[], time, time, int, text) from public, anon;
grant execute on function public.create_clinic_sessions(uuid, date, int, int[], time, time, int, text) to authenticated;

-- Latest definition (20261129000400_query_performance.sql) with the series
-- columns added at the end. Still not security_invoker: it counts bookings
-- the caller can't read, exposes only counts, and answers active users only.
create or replace view public.clinic_session_availability as
select
  s.id as session_id,
  s.doctor_id,
  s.session_date,
  s.start_time,
  s.end_time,
  s.capacity,
  s.status,
  s.cancel_reason,
  coalesce(b.booked, 0)::int as booked_count,
  greatest(s.capacity - coalesce(b.booked, 0), 0)::int as places_left,
  (
    s.status = 'scheduled'
    and (s.session_date + s.end_time) > (select public.hospital_now())
    and s.session_date <= (select public.booking_window_end())
    and coalesce(b.booked, 0) < s.capacity
  ) as is_bookable,
  s.room,
  coalesce(w.waiting, 0)::int as waitlist_count,
  (
    s.status = 'scheduled'
    and (s.session_date + s.end_time) > (select public.hospital_now())
    and s.session_date <= (select public.booking_window_end())
  ) as in_booking_window,
  s.series_id,
  s.series_weekdays,
  s.series_weeks
from public.clinic_sessions s
left join lateral (
  select count(*) as booked
  from public.appointments a
  where a.session_id = s.id and a.status <> 'cancelled'
) b on true
left join lateral (
  select count(*) as waiting
  from public.session_waitlist q
  where q.session_id = s.id and q.status = 'waiting'
) w on true
where (select public.is_active_user());

revoke all on public.clinic_session_availability from public, anon;
grant select on public.clinic_session_availability to authenticated;

-- -------------------------------------------------------------------------
-- 2. Appointments list (admin)
-- -------------------------------------------------------------------------
-- One row per booking or waitlist entry, with the display status the admin
-- screens use:
--   booked      appointment pending/confirmed, not checked in
--   checked_in  confirmed and checked in, not finished (waiting, or with the
--               doctor when called_at is set)
--   seen        completed
--   no_show     no_show
--   cancelled   cancelled (by the patient, staff, or with its session)
--   waitlist    a session_waitlist entry still waiting (entries that got a
--               place appear as their booking; left/expired ones are hidden)
-- The day is the visit date (session date) in hospital time:
--   today = hospital_now()::date, upcoming = later, past = earlier.
-- Search matches the patient's name, the account holder's name or the
-- doctor's name (case-insensitive, anywhere; % and _ are literal).
--
-- Internal: called only by the two admin RPCs below (which check the caller),
-- so both always agree.
create or replace function public.admin_appointment_rows(p_period text, p_search text)
returns table (
  kind text,
  id uuid,
  status text,
  appointment_status text,
  session_id uuid,
  session_date date,
  start_time time,
  end_time time,
  room text,
  session_status text,
  doctor_id uuid,
  doctor_name text,
  specialty text,
  beneficiary_id uuid,
  patient_name text,
  relationship text,
  year_of_birth int,
  account_holder_id uuid,
  holder_name text,
  checked_in_at timestamptz,
  called_at timestamptz,
  queue_number int,
  source text,
  waitlist_position int,
  created_at timestamptz
)
language sql
stable
set search_path = public
as $$
  with bounds as (
    select (select public.hospital_now())::date as today
  ),
  pattern as (
    select case
      when nullif(trim(coalesce(p_search, '')), '') is null then null
      else '%' || replace(replace(replace(trim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
    end as p
  ),
  appts as (
    select
      'appointment'::text as kind,
      a.id,
      case
        when a.status = 'cancelled' then 'cancelled'
        when a.status = 'completed' then 'seen'
        when a.status = 'no_show' then 'no_show'
        when a.status = 'confirmed' and a.checked_in_at is not null then 'checked_in'
        else 'booked'
      end as status,
      a.status as appointment_status,
      a.session_id,
      a.appointment_date as session_date,
      coalesce(s.start_time, a.start_time) as start_time,
      s.end_time,
      coalesce(s.room, a.room) as room,
      s.status as session_status,
      a.doctor_id,
      a.beneficiary_id,
      coalesce(a.account_holder_id, a.patient_id) as account_holder_id,
      a.checked_in_at,
      a.called_at,
      a.queue_number,
      a.source,
      null::int as waitlist_position,
      a.created_at
    from public.appointments a
    left join public.clinic_sessions s on s.id = a.session_id
    cross join bounds
    where case p_period
      when 'today' then a.appointment_date = bounds.today
      when 'upcoming' then a.appointment_date > bounds.today
      when 'past' then a.appointment_date < bounds.today
    end
  ),
  waits as (
    select
      'waitlist'::text as kind,
      w.id,
      'waitlist'::text as status,
      null::text as appointment_status,
      w.session_id,
      s.session_date,
      s.start_time,
      s.end_time,
      s.room,
      s.status as session_status,
      s.doctor_id,
      w.beneficiary_id,
      w.account_holder_id,
      null::timestamptz as checked_in_at,
      null::timestamptz as called_at,
      null::int as queue_number,
      null::text as source,
      (row_number() over (partition by w.session_id order by w.created_at, w.id))::int as waitlist_position,
      w.created_at
    from public.session_waitlist w
    join public.clinic_sessions s on s.id = w.session_id
    cross join bounds
    where w.status = 'waiting'
      and case p_period
        when 'today' then s.session_date = bounds.today
        when 'upcoming' then s.session_date > bounds.today
        when 'past' then s.session_date < bounds.today
      end
  ),
  combined as (
    select * from appts
    union all
    select * from waits
  )
  select
    c.kind,
    c.id,
    c.status,
    c.appointment_status,
    c.session_id,
    c.session_date,
    c.start_time,
    c.end_time,
    c.room,
    c.session_status,
    c.doctor_id,
    coalesce(dp.full_name, 'Doctor'),
    d.specialty,
    c.beneficiary_id,
    coalesce(b.display_name, hp.full_name, 'Patient'),
    b.relationship,
    extract(year from b.dob)::int,
    c.account_holder_id,
    case when b.relationship is distinct from 'self' then hp.full_name end,
    c.checked_in_at,
    c.called_at,
    c.queue_number,
    c.source,
    c.waitlist_position,
    c.created_at
  from combined c
  cross join pattern
  left join public.beneficiaries b on b.id = c.beneficiary_id
  left join public.profiles hp on hp.id = c.account_holder_id
  left join public.profiles dp on dp.id = c.doctor_id
  left join public.doctors d on d.id = c.doctor_id
  where pattern.p is null
     or b.display_name ilike pattern.p escape '\'
     or hp.full_name ilike pattern.p escape '\'
     or dp.full_name ilike pattern.p escape '\'
$$;

revoke execute on function public.admin_appointment_rows(text, text) from public, anon, authenticated;

create or replace function public.admin_appointments(
  p_period text,
  p_status text default null,
  p_search text default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  kind text,
  id uuid,
  status text,
  appointment_status text,
  session_id uuid,
  session_date date,
  start_time time,
  end_time time,
  room text,
  session_status text,
  doctor_id uuid,
  doctor_name text,
  specialty text,
  beneficiary_id uuid,
  patient_name text,
  relationship text,
  year_of_birth int,
  account_holder_id uuid,
  holder_name text,
  checked_in_at timestamptz,
  called_at timestamptz,
  queue_number int,
  source text,
  waitlist_position int,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_caller();
  if public.current_role() is distinct from 'admin' then
    raise exception 'Only administrators can list appointments.' using errcode = '42501';
  end if;
  if p_period is null or p_period not in ('today', 'upcoming', 'past') then
    raise exception 'Unknown period: %', p_period using errcode = '22023';
  end if;
  if p_status is not null
     and p_status not in ('booked', 'checked_in', 'seen', 'no_show', 'cancelled', 'waitlist') then
    raise exception 'Unknown status: %', p_status using errcode = '22023';
  end if;

  -- Today and upcoming: soonest first. Past: most recent first.
  return query
  select r.*
  from public.admin_appointment_rows(p_period, p_search) r
  where p_status is null or r.status = p_status
  order by
    case when p_period = 'past' then null else r.session_date end asc,
    case when p_period = 'past' then null else r.start_time end asc,
    case when p_period = 'past' then r.session_date end desc,
    case when p_period = 'past' then r.start_time end desc,
    r.patient_name,
    r.id
  limit greatest(1, least(coalesce(p_limit, 50), 200))
  offset greatest(0, coalesce(p_offset, 0));
end;
$$;

-- Counts for the status pills. total = every row the list can show for this
-- period and search (all statuses, including waitlist).
create or replace function public.admin_appointment_counts(
  p_period text,
  p_search text default null
)
returns table (
  total int,
  booked int,
  checked_in int,
  seen int,
  no_show int,
  cancelled int,
  waitlist int
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_caller();
  if public.current_role() is distinct from 'admin' then
    raise exception 'Only administrators can list appointments.' using errcode = '42501';
  end if;
  if p_period is null or p_period not in ('today', 'upcoming', 'past') then
    raise exception 'Unknown period: %', p_period using errcode = '22023';
  end if;

  return query
  select
    count(*)::int,
    count(*) filter (where r.status = 'booked')::int,
    count(*) filter (where r.status = 'checked_in')::int,
    count(*) filter (where r.status = 'seen')::int,
    count(*) filter (where r.status = 'no_show')::int,
    count(*) filter (where r.status = 'cancelled')::int,
    count(*) filter (where r.status = 'waitlist')::int
  from public.admin_appointment_rows(p_period, p_search) r;
end;
$$;

revoke execute on function public.admin_appointments(text, text, text, int, int) from public, anon;
grant execute on function public.admin_appointments(text, text, text, int, int) to authenticated;
revoke execute on function public.admin_appointment_counts(text, text) from public, anon;
grant execute on function public.admin_appointment_counts(text, text) to authenticated;

-- -------------------------------------------------------------------------
-- 3. Patient directory (admin)
-- -------------------------------------------------------------------------
-- One row per patient account (profiles.role = 'patient', active or not).
-- Visit figures cover the whole account: the holder and every family member
-- they book for (bookings are made and managed by the account holder).
--   visit_count     visits seen (status completed)
--   no_show_count   no-shows
--   upcoming_count  pending/confirmed visits from today (hospital time)
--   last_visit_date latest seen visit
-- dob is the holder's own ("self") record; null until they add it.
-- Search: name or phone, anywhere, case-insensitive (% and _ literal).
-- total_count is the number of matching patients (for paging).
create or replace function public.admin_patient_directory(
  p_search text default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id uuid,
  full_name text,
  phone text,
  email text,
  is_active boolean,
  created_at timestamptz,
  dob date,
  visit_count int,
  no_show_count int,
  upcoming_count int,
  last_visit_date date,
  total_count int
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_term text := nullif(trim(coalesce(p_search, '')), '');
  v_pattern text;
  v_today date := public.hospital_now()::date;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_caller();
  if public.current_role() is distinct from 'admin' then
    raise exception 'Only administrators can list patients.' using errcode = '42501';
  end if;

  if v_term is not null then
    v_pattern := '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  with matches as (
    select p.id, p.full_name, p.phone, p.is_active, p.created_at,
           count(*) over () as total_count
    from public.profiles p
    where p.role = 'patient'
      and (
        v_pattern is null
        or p.full_name ilike v_pattern escape '\'
        or p.phone ilike v_pattern escape '\'
      )
    order by p.full_name, p.id
    limit greatest(1, least(coalesce(p_limit, 50), 100))
    offset greatest(0, coalesce(p_offset, 0))
  )
  select
    m.id,
    m.full_name,
    m.phone,
    u.email::text,
    m.is_active,
    m.created_at,
    self.dob,
    coalesce(v.seen, 0)::int,
    coalesce(v.no_show, 0)::int,
    coalesce(v.upcoming, 0)::int,
    v.last_visit,
    m.total_count::int
  from matches m
  left join auth.users u on u.id = m.id
  left join lateral (
    select b.dob
    from public.beneficiaries b
    where b.account_holder_id = m.id and b.relationship = 'self'
    limit 1
  ) self on true
  left join lateral (
    select
      count(*) filter (where a.status = 'completed') as seen,
      count(*) filter (where a.status = 'no_show') as no_show,
      count(*) filter (where a.status in ('pending', 'confirmed') and a.appointment_date >= v_today) as upcoming,
      max(a.appointment_date) filter (where a.status = 'completed') as last_visit
    from public.appointments a
    where a.account_holder_id = m.id
       or (a.account_holder_id is null and a.patient_id = m.id)
  ) v on true
  order by m.full_name, m.id;
end;
$$;

revoke execute on function public.admin_patient_directory(text, int, int) from public, anon;
grant execute on function public.admin_patient_directory(text, int, int) to authenticated;

-- -------------------------------------------------------------------------
-- 4. Roster staff (admin)
-- -------------------------------------------------------------------------
-- Every doctor and admin account (active or not). sessions_this_week counts
-- the doctor's scheduled (not cancelled) sessions dated in the current
-- hospital week, Monday to Sunday, including ones already over; null for
-- admins. doctor_is_active / is_accepting_bookings are null for admins.
create or replace function public.admin_roster_staff()
returns table (
  id uuid,
  full_name text,
  email text,
  role text,
  is_active boolean,
  phone text,
  specialty text,
  department text,
  doctor_is_active boolean,
  is_accepting_bookings boolean,
  sessions_this_week int,
  last_sign_in_at timestamptz,
  email_confirmed boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_week_start date := date_trunc('week', public.hospital_now())::date;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_caller();
  if public.current_role() is distinct from 'admin' then
    raise exception 'Only administrators can list staff.' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.full_name,
    u.email::text,
    p.role,
    p.is_active,
    p.phone,
    d.specialty,
    d.department,
    case when p.role = 'doctor' then d.is_active end,
    case when p.role = 'doctor' then d.is_accepting_bookings end,
    case when p.role = 'doctor' then (
      select count(*)::int
      from public.clinic_sessions s
      where s.doctor_id = p.id
        and s.status = 'scheduled'
        and s.session_date between v_week_start and v_week_start + 6
    ) end,
    u.last_sign_in_at,
    u.email_confirmed_at is not null
  from public.profiles p
  left join auth.users u on u.id = p.id
  left join public.doctors d on d.id = p.id
  where p.role in ('doctor', 'admin')
  order by case p.role when 'doctor' then 0 else 1 end, p.full_name, p.id;
end;
$$;

revoke execute on function public.admin_roster_staff() from public, anon;
grant execute on function public.admin_roster_staff() to authenticated;

-- -------------------------------------------------------------------------
-- 5. Cancelled sessions: who was told (admin)
-- -------------------------------------------------------------------------
-- Per cancelled session on p_date (default: today, hospital time):
--   cancelled_bookings    bookings on the session with status cancelled
--                         (includes any the patient cancelled themselves
--                         before the session was cancelled)
--   patients_to_notify    distinct recipients (account holders) of a
--                         'visit_cancelled' message for those bookings
--   patients_notified     ... with at least one channel sent
--   patients_pending      ... nothing sent yet, at least one still pending
--   patients_not_reached  ... every channel skipped (opted out / no device)
--                         or failed
create or replace function public.admin_session_cancellations(p_date date default null)
returns table (
  session_id uuid,
  doctor_id uuid,
  doctor_name text,
  specialty text,
  session_date date,
  start_time time,
  end_time time,
  room text,
  cancel_reason text,
  cancelled_bookings int,
  patients_to_notify int,
  patients_notified int,
  patients_pending int,
  patients_not_reached int
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_date date := coalesce(p_date, public.hospital_now()::date);
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_caller();
  if public.current_role() is distinct from 'admin' then
    raise exception 'Only administrators can see cancellations.' using errcode = '42501';
  end if;

  return query
  select
    s.id,
    s.doctor_id,
    coalesce(dp.full_name, 'Doctor'),
    d.specialty,
    s.session_date,
    s.start_time,
    s.end_time,
    s.room,
    s.cancel_reason,
    (select count(*)::int from public.appointments a
     where a.session_id = s.id and a.status = 'cancelled'),
    count(r.recipient_id)::int,
    count(r.recipient_id) filter (where r.sent)::int,
    count(r.recipient_id) filter (where not r.sent and r.pending)::int,
    count(r.recipient_id) filter (where not r.sent and not r.pending)::int
  from public.clinic_sessions s
  left join public.profiles dp on dp.id = s.doctor_id
  left join public.doctors d on d.id = s.doctor_id
  left join lateral (
    select
      n.recipient_id,
      bool_or(n.status = 'sent') as sent,
      bool_or(n.status = 'pending') as pending
    from public.notification_deliveries n
    join public.appointments a on a.id = n.appointment_id
    where a.session_id = s.id
      and n.event_type = 'visit_cancelled'
    group by n.recipient_id
  ) r on true
  where s.session_date = v_date
    and s.status = 'cancelled'
  group by s.id, dp.full_name, d.specialty
  order by s.start_time, s.id;
end;
$$;

revoke execute on function public.admin_session_cancellations(date) from public, anon;
grant execute on function public.admin_session_cancellations(date) to authenticated;

-- -------------------------------------------------------------------------
-- 6. Visit report
-- -------------------------------------------------------------------------
-- Same signature and fields as 20261129000300_visit_reports.sql. Changes:
--   * Visits on cancelled sessions are left out of every figure (their
--     bookings are all cancelled, so before this they only inflated
--     'cancelled'). 'cancelled' now counts bookings cancelled individually.
--   * New totals: sessions (scheduled sessions dated in the range),
--     capacity (their places), attendance_pct (seen / booked),
--     no_show_pct (no_show / (seen + no_show)), places_filled_pct
--     (booked / capacity). Percentages have one decimal, null when the
--     divisor is 0. 'booked' (non-cancelled bookings) includes visits still
--     open in the range, so ranges ending today count today's unseen visits.
--   * New per doctor: specialty, sessions, capacity, attendance_pct,
--     no_show_pct, places_filled_pct. Doctors with sessions in the range but
--     no bookings are listed too.
create or replace function public.visit_report(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return jsonb_build_object('success', false, 'code', 'NOT_AUTHENTICATED');
  end if;
  perform public.assert_active_caller();
  if public.current_role() is distinct from 'admin' then
    return jsonb_build_object('success', false, 'code', 'FORBIDDEN');
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    return jsonb_build_object('success', false, 'code', 'INVALID_INPUT');
  end if;

  return (
    with report_rows as (
      select
        a.doctor_id,
        a.appointment_date as visit_date,
        a.status,
        case when a.called_at is not null and a.checked_in_at is not null
          then extract(epoch from (a.called_at - a.checked_in_at)) / 60 end as wait_minutes,
        case when a.status = 'completed' and a.called_at is not null and a.finished_at is not null
          then extract(epoch from (a.finished_at - a.called_at)) / 60 end as visit_minutes
      from public.appointments a
      join public.clinic_sessions s on s.id = a.session_id
      where a.appointment_date between p_from and p_to
        and s.status <> 'cancelled'
    ),
    session_rows as (
      select s.doctor_id, s.capacity
      from public.clinic_sessions s
      where s.session_date between p_from and p_to
        and s.status = 'scheduled'
    ),
    row_totals as (
      select
        count(*) filter (where status <> 'cancelled') as booked,
        count(*) filter (where status = 'completed') as seen,
        count(*) filter (where status = 'no_show') as no_show,
        count(*) filter (where status = 'cancelled') as cancelled,
        count(*) filter (where status in ('pending', 'confirmed')) as upcoming,
        round(avg(wait_minutes), 1) as avg_wait_minutes,
        round(avg(visit_minutes), 1) as avg_visit_minutes
      from report_rows
    ),
    session_totals as (
      select count(*) as sessions, coalesce(sum(capacity), 0) as capacity
      from session_rows
    ),
    totals as (
      select jsonb_build_object(
        'booked', t.booked,
        'seen', t.seen,
        'no_show', t.no_show,
        'cancelled', t.cancelled,
        'upcoming', t.upcoming,
        'avg_wait_minutes', t.avg_wait_minutes,
        'avg_visit_minutes', t.avg_visit_minutes,
        'sessions', st.sessions,
        'capacity', st.capacity,
        'attendance_pct', round(100.0 * t.seen / nullif(t.booked, 0), 1),
        'no_show_pct', round(100.0 * t.no_show / nullif(t.seen + t.no_show, 0), 1),
        'places_filled_pct', round(100.0 * t.booked / nullif(st.capacity, 0), 1)
      ) as j
      from row_totals t cross join session_totals st
    ),
    doctor_rows as (
      select
        r.doctor_id,
        count(*) filter (where r.status <> 'cancelled') as booked,
        count(*) filter (where r.status = 'completed') as seen,
        count(*) filter (where r.status = 'no_show') as no_show,
        count(*) filter (where r.status = 'cancelled') as cancelled,
        round(avg(r.wait_minutes), 1) as avg_wait_minutes
      from report_rows r
      group by r.doctor_id
    ),
    doctor_sessions as (
      select sr.doctor_id, count(*) as sessions, sum(sr.capacity) as capacity
      from session_rows sr
      group by sr.doctor_id
    ),
    per_doctor as (
      select jsonb_build_object(
        'doctor_id', x.doctor_id,
        'name', coalesce(p.full_name, 'Doctor'),
        'specialty', d.specialty,
        'booked', coalesce(dr.booked, 0),
        'seen', coalesce(dr.seen, 0),
        'no_show', coalesce(dr.no_show, 0),
        'cancelled', coalesce(dr.cancelled, 0),
        'avg_wait_minutes', dr.avg_wait_minutes,
        'sessions', coalesce(ds.sessions, 0),
        'capacity', coalesce(ds.capacity, 0),
        'attendance_pct', round(100.0 * dr.seen / nullif(dr.booked, 0), 1),
        'no_show_pct', round(100.0 * dr.no_show / nullif(dr.seen + dr.no_show, 0), 1),
        'places_filled_pct', round(100.0 * coalesce(dr.booked, 0) / nullif(ds.capacity, 0), 1)
      ) as j
      from (
        select doctor_id from doctor_rows
        union
        select doctor_id from doctor_sessions
      ) x
      left join doctor_rows dr on dr.doctor_id = x.doctor_id
      left join doctor_sessions ds on ds.doctor_id = x.doctor_id
      left join public.profiles p on p.id = x.doctor_id
      left join public.doctors d on d.id = x.doctor_id
    ),
    per_day as (
      select jsonb_build_object(
        'date', r.visit_date,
        'booked', count(*) filter (where r.status <> 'cancelled'),
        'seen', count(*) filter (where r.status = 'completed'),
        'no_show', count(*) filter (where r.status = 'no_show')
      ) as j
      from report_rows r
      group by r.visit_date
    )
    select jsonb_build_object(
      'success', true,
      'from', p_from,
      'to', p_to,
      'totals', (select j from totals),
      'doctors', coalesce((select jsonb_agg(j order by j->>'name') from per_doctor), '[]'::jsonb),
      'days', coalesce((select jsonb_agg(j order by j->>'date') from per_day), '[]'::jsonb)
    )
  );
end;
$$;

revoke execute on function public.visit_report(date, date) from public, anon;
grant execute on function public.visit_report(date, date) to authenticated;
