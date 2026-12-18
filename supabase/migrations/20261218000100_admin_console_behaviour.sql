-- =========================================================================
-- Admin console: behaviour changes
-- Runs after 20261218000000_admin_console_reads.sql.
--
--   * Activity log. admin_audit_log becomes the hospital's activity log: it
--     gains a `category` (check_in, booking, session, staff, accounts,
--     settings, automatic) and now also records visits and sessions, not
--     only admin actions:
--       - bookings made / moved / cancelled, follow-ups, waitlist
--         auto-bookings (trigger on appointments)
--       - check-ins, calls, "seen" and no-shows, by staff, the patient or
--         housekeeping (trigger on appointments)
--       - sessions cancelled / edited / removed (trigger on clinic_sessions)
--         and created (one entry per create_clinic_sessions call)
--       - reminders sent by run_visit_housekeeping (one entry per run and
--         kind, with the count)
--     Entries keep ids, not names; admin_activity() resolves names when read,
--     so a deleted account's name doesn't linger in the log. Clients can't
--     write the log; admins read it. A logging failure never undoes the
--     action being logged (it is skipped with a WARNING).
--   * appointments.checked_in_by: who checked the patient in (the patient
--     with the poster code, or staff). Set by a trigger whenever
--     checked_in_at is set; nobody can write it directly.
--   * hospital_settings.check_in_closes_minutes: check-in closes this many
--     minutes before the session ends (0 = at the end, as before), for
--     patients and staff alike.
--   * Separate evening-before / on-the-day reminder switches.
--     reminders_enabled stays as "either is on" so older clients keep
--     working: setting it alone sets both.
--   * beneficiaries.access_needs (shown to reception) and
--     staff_session_queue() for the reception queue.
--
-- Function bodies replaced here are copied from their latest definitions
-- with only the changes listed at each one.
--
-- Idempotent: safe to re-run.
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. Activity log: categories
-- -------------------------------------------------------------------------
-- Existing actions and where they appear in the Activity filter:
--   staff     user_invited, user_invite_revoked, user_invite_resent,
--             doctor_invite_created, doctor_invite_revoked
--   accounts  user_role_changed, profile_deactivated, profile_reactivated
--   settings  hospital_info_updated, hospital_settings_updated,
--             check_in_code_rotated
-- New actions:
--   session   sessions_created, session_cancelled, session_updated,
--             session_removed
--   booking   booking_created, follow_up_booked, booking_moved,
--             booking_cancelled
--   check_in  checked_in, patient_called, call_undone, visit_seen,
--             visit_no_show (by a person)
--   automatic visit_seen / visit_no_show by housekeeping, waitlist_booked,
--             reminders_sent
-- Anything else (e.g. a future Edge Function action) defaults to staff.
create or replace function public.activity_category_for(p_action text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_action in ('user_role_changed', 'profile_deactivated', 'profile_reactivated') then 'accounts'
    when p_action in ('hospital_info_updated', 'hospital_settings_updated', 'check_in_code_rotated') then 'settings'
    when p_action in ('sessions_created', 'session_cancelled', 'session_updated', 'session_removed') then 'session'
    when p_action in ('booking_created', 'follow_up_booked', 'booking_moved', 'booking_cancelled') then 'booking'
    when p_action in ('checked_in', 'patient_called', 'call_undone', 'visit_seen', 'visit_no_show') then 'check_in'
    when p_action in ('waitlist_booked', 'reminders_sent') then 'automatic'
    else 'staff'
  end;
$$;

revoke execute on function public.activity_category_for(text) from public, anon, authenticated;

alter table public.admin_audit_log add column if not exists category text;

-- log_admin_audit and the admin-users Edge Function don't pass a category.
create or replace function public.stamp_audit_category()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.category := coalesce(new.category, public.activity_category_for(new.action));
  return new;
end;
$$;

revoke execute on function public.stamp_audit_category() from public, anon, authenticated;

drop trigger if exists admin_audit_log_stamp_category on public.admin_audit_log;
create trigger admin_audit_log_stamp_category
  before insert on public.admin_audit_log
  for each row execute function public.stamp_audit_category();

update public.admin_audit_log
set category = public.activity_category_for(action)
where category is null;

alter table public.admin_audit_log alter column category set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'admin_audit_log_category_check') then
    alter table public.admin_audit_log
      add constraint admin_audit_log_category_check check (
        category in ('check_in', 'booking', 'session', 'staff', 'accounts', 'settings', 'automatic')
      );
  end if;
end;
$$;

create index if not exists admin_audit_log_category_created_idx
  on public.admin_audit_log (category, created_at desc);

-- Append-only for clients (RLS already had no write policy; this makes it
-- explicit). The service role (Edge Function) is unaffected.
revoke insert, update, delete, truncate on public.admin_audit_log from anon, authenticated;

-- Writes one entry for anyone (log_admin_audit only writes for admins).
-- Never raises: the visit, booking or housekeeping run being logged must not
-- fail because its log entry did.
create or replace function public.log_activity(
  p_category text,
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_metadata jsonb,
  p_actor_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.admin_audit_log (actor_id, action, target_type, target_id, metadata, category)
  values (p_actor_id, p_action, p_target_type, p_target_id, coalesce(p_metadata, '{}'::jsonb), p_category);
exception when others then
  raise warning 'activity log entry % skipped: %', p_action, sqlerrm;
end;
$$;

revoke execute on function public.log_activity(text, text, text, uuid, jsonb, uuid) from public, anon, authenticated;

-- -------------------------------------------------------------------------
-- 2. Who checked the patient in
-- -------------------------------------------------------------------------
alter table public.appointments
  add column if not exists checked_in_by uuid references public.profiles(id) on delete set null;

create index if not exists appointments_checked_in_by_idx
  on public.appointments (checked_in_by) where checked_in_by is not null;

-- The caller who sets checked_in_at (check_in_visit runs as its owner but
-- auth.uid() is still the signed-in user). Any other write keeps the old
-- value, so it can't be forged through a direct update.
create or replace function public.stamp_checked_in_by()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.checked_in_at is null then
      new.checked_in_by := null;
    elsif current_user in ('authenticated', 'anon') then
      new.checked_in_by := auth.uid();
    end if;
  elsif new.checked_in_at is distinct from old.checked_in_at then
    new.checked_in_by := case when new.checked_in_at is not null then auth.uid() end;
  else
    new.checked_in_by := old.checked_in_by;
  end if;
  return new;
end;
$$;

revoke execute on function public.stamp_checked_in_by() from public, anon, authenticated;

drop trigger if exists appointments_stamp_checked_in_by on public.appointments;
create trigger appointments_stamp_checked_in_by
  before insert or update on public.appointments
  for each row execute function public.stamp_checked_in_by();

-- -------------------------------------------------------------------------
-- 3. Activity: bookings and the visit flow (trigger on appointments)
-- -------------------------------------------------------------------------
-- A trigger rather than edits to book_session, move_session_booking,
-- cancel_appointment, check_in_visit, advance_visit, book_follow_up,
-- promote_waitlist and run_visit_housekeeping: it sees every path that
-- changes a visit (including doctors' direct status updates) without
-- touching eight function bodies.
--
-- Metadata: session_id, doctor_id, beneficiary_id, account_holder_id,
-- session_date, start_time, plus per action: source (bookings),
-- from_session_id / from_date / from_start_time (moves), queue_number
-- (check-in), by_staff (check-in, cancel: the actor isn't the account).
-- Bookings cancelled together with their session are not logged one by one:
-- the session_cancelled entry carries the count.
create or replace function public.log_appointment_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_holder uuid := coalesce(new.account_holder_id, new.patient_id);
  v_by_staff boolean := v_actor is not null
    and v_actor is distinct from new.account_holder_id
    and v_actor is distinct from new.patient_id;
  v_meta jsonb;
begin
  begin
    v_meta := jsonb_strip_nulls(jsonb_build_object(
      'session_id', new.session_id,
      'doctor_id', new.doctor_id,
      'beneficiary_id', new.beneficiary_id,
      'account_holder_id', v_holder,
      'session_date', new.appointment_date,
      'start_time', new.start_time
    ));

    if tg_op = 'INSERT' then
      if new.source = 'waitlist' then
        perform public.log_activity('automatic', 'waitlist_booked', 'appointment', new.id,
          v_meta || jsonb_build_object('source', new.source), null);
      else
        perform public.log_activity('booking',
          case when new.source = 'follow_up' then 'follow_up_booked' else 'booking_created' end,
          'appointment', new.id,
          v_meta || jsonb_build_object('source', new.source), v_actor);
      end if;
      return null;
    end if;

    if new.session_id is distinct from old.session_id and new.status <> 'cancelled' then
      perform public.log_activity('booking', 'booking_moved', 'appointment', new.id,
        v_meta || jsonb_strip_nulls(jsonb_build_object(
          'from_session_id', old.session_id,
          'from_date', old.appointment_date,
          'from_start_time', old.start_time
        )), v_actor);
    end if;

    if new.status is distinct from old.status then
      if new.status = 'cancelled' then
        if not exists (
          select 1 from public.clinic_sessions s
          where s.id = new.session_id and s.status = 'cancelled'
        ) then
          perform public.log_activity('booking', 'booking_cancelled', 'appointment', new.id,
            v_meta || jsonb_build_object('by_staff', v_by_staff), v_actor);
        end if;
      elsif new.status in ('completed', 'no_show') then
        perform public.log_activity(
          case when v_actor is null then 'automatic' else 'check_in' end,
          case new.status when 'completed' then 'visit_seen' else 'visit_no_show' end,
          'appointment', new.id,
          v_meta || jsonb_build_object('automatic', v_actor is null), v_actor);
      end if;
    end if;

    if old.checked_in_at is null and new.checked_in_at is not null then
      perform public.log_activity('check_in', 'checked_in', 'appointment', new.id,
        v_meta || jsonb_strip_nulls(jsonb_build_object(
          'queue_number', new.queue_number,
          'by_staff', v_by_staff
        )), v_actor);
    end if;

    if old.called_at is null and new.called_at is not null then
      perform public.log_activity('check_in', 'patient_called', 'appointment', new.id,
        v_meta || jsonb_strip_nulls(jsonb_build_object('queue_number', new.queue_number)), v_actor);
    elsif old.called_at is not null and new.called_at is null and new.status = 'confirmed' then
      perform public.log_activity('check_in', 'call_undone', 'appointment', new.id,
        v_meta || jsonb_strip_nulls(jsonb_build_object('queue_number', new.queue_number)), v_actor);
    end if;
  exception when others then
    raise warning 'activity log skipped for appointment %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

revoke execute on function public.log_appointment_activity() from public, anon, authenticated;

drop trigger if exists appointments_activity_insert on public.appointments;
create trigger appointments_activity_insert
  after insert on public.appointments
  for each row execute function public.log_appointment_activity();

-- Only the changes that are logged (reminder bookkeeping updates skip it).
drop trigger if exists appointments_activity_update on public.appointments;
create trigger appointments_activity_update
  after update on public.appointments
  for each row
  when (
    old.status is distinct from new.status
    or old.session_id is distinct from new.session_id
    or old.checked_in_at is distinct from new.checked_in_at
    or old.called_at is distinct from new.called_at
  )
  execute function public.log_appointment_activity();

-- -------------------------------------------------------------------------
-- 4. Activity: sessions
-- -------------------------------------------------------------------------
-- Cancelled / edited / removed via trigger (cancel_clinic_session,
-- update_clinic_session). session_cancelled records how many live bookings
-- the cancellation is about to cancel (the session row is updated before
-- its bookings) and how many accounts they belong to.
create or replace function public.log_session_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.clinic_sessions%rowtype;
  v_meta jsonb;
  v_bookings int;
  v_accounts int;
begin
  begin
    if tg_op = 'DELETE' then
      v_row := old;
    else
      v_row := new;
    end if;
    v_meta := jsonb_strip_nulls(jsonb_build_object(
      'doctor_id', v_row.doctor_id,
      'session_date', v_row.session_date,
      'start_time', v_row.start_time,
      'end_time', v_row.end_time,
      'room', v_row.room,
      'capacity', v_row.capacity
    ));

    if tg_op = 'DELETE' then
      perform public.log_activity('session', 'session_removed', 'clinic_session', old.id, v_meta, auth.uid());
      return null;
    end if;

    if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
      select count(*), count(distinct coalesce(a.account_holder_id, a.patient_id))
      into v_bookings, v_accounts
      from public.appointments a
      where a.session_id = new.id and a.status in ('pending', 'confirmed');

      perform public.log_activity('session', 'session_cancelled', 'clinic_session', new.id,
        v_meta || jsonb_strip_nulls(jsonb_build_object(
          'reason', new.cancel_reason,
          'bookings_cancelled', v_bookings,
          'accounts_affected', v_accounts
        )), auth.uid());
    elsif new.room is distinct from old.room or new.capacity is distinct from old.capacity then
      perform public.log_activity('session', 'session_updated', 'clinic_session', new.id,
        v_meta || jsonb_build_object(
          'from_room', old.room,
          'from_capacity', old.capacity
        ), auth.uid());
    end if;
  exception when others then
    raise warning 'activity log skipped for session: %', sqlerrm;
  end;
  return null;
end;
$$;

revoke execute on function public.log_session_activity() from public, anon, authenticated;

drop trigger if exists clinic_sessions_activity_update on public.clinic_sessions;
create trigger clinic_sessions_activity_update
  after update on public.clinic_sessions
  for each row
  when (
    old.status is distinct from new.status
    or old.room is distinct from new.room
    or old.capacity is distinct from new.capacity
  )
  execute function public.log_session_activity();

drop trigger if exists clinic_sessions_activity_delete on public.clinic_sessions;
create trigger clinic_sessions_activity_delete
  after delete on public.clinic_sessions
  for each row execute function public.log_session_activity();

-- Creation is logged inside create_clinic_sessions so a weekly batch is one
-- entry, not one per session. Same signature and body as
-- 20261218000000_admin_console_reads.sql, plus the first created session id,
-- the first/last dates and the log entry.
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
  v_id uuid;
  v_first_id uuid;
  v_first date;
  v_last date;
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
    )
    returning id into v_id;
    v_created := v_created + 1;
    v_first_id := coalesce(v_first_id, v_id);
    v_first := coalesce(v_first, v_date);
    v_last := v_date;
  end loop;

  if v_created > 0 then
    perform public.log_activity('session', 'sessions_created', 'clinic_session', v_first_id,
      jsonb_strip_nulls(jsonb_build_object(
        'doctor_id', p_doctor_id,
        'first_date', v_first,
        'last_date', v_last,
        'start_time', p_start_time,
        'end_time', p_end_time,
        'capacity', p_capacity,
        'room', v_room,
        'created', v_created,
        'skipped', v_skipped,
        'series_id', v_series,
        'weekdays', case when v_series is not null then to_jsonb(v_weekdays) end,
        'weeks', case when v_series is not null then p_weeks end
      )), v_uid);
  end if;

  return jsonb_build_object(
    'success', true, 'created', v_created, 'skipped', v_skipped,
    'series_id', case when v_created > 0 then v_series end
  );
end;
$$;

revoke execute on function public.create_clinic_sessions(uuid, date, int, int[], time, time, int, text) from public, anon;
grant execute on function public.create_clinic_sessions(uuid, date, int, int[], time, time, int, text) to authenticated;

-- -------------------------------------------------------------------------
-- 5. Settings: check-in closing time, separate reminder switches
-- -------------------------------------------------------------------------
alter table public.hospital_settings
  add column if not exists check_in_closes_minutes int not null default 0
    check (check_in_closes_minutes between 0 and 240);

-- New switches start from the current reminders_enabled (only when the
-- column is first added, so re-running never overwrites an admin's choice).
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'hospital_settings'
      and column_name = 'reminder_evening_enabled'
  ) then
    alter table public.hospital_settings
      add column reminder_evening_enabled boolean not null default true;
    update public.hospital_settings set reminder_evening_enabled = reminders_enabled;
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'hospital_settings'
      and column_name = 'reminder_morning_enabled'
  ) then
    alter table public.hospital_settings
      add column reminder_morning_enabled boolean not null default true;
    update public.hospital_settings set reminder_morning_enabled = reminders_enabled;
  end if;
end;
$$;

-- reminders_enabled = evening or morning. A write that changes only
-- reminders_enabled (older clients) switches both.
create or replace function public.sync_reminder_switches()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.reminders_enabled is distinct from old.reminders_enabled
     and new.reminder_evening_enabled is not distinct from old.reminder_evening_enabled
     and new.reminder_morning_enabled is not distinct from old.reminder_morning_enabled then
    new.reminder_evening_enabled := new.reminders_enabled;
    new.reminder_morning_enabled := new.reminders_enabled;
  else
    new.reminders_enabled := new.reminder_evening_enabled or new.reminder_morning_enabled;
  end if;
  return new;
end;
$$;

revoke execute on function public.sync_reminder_switches() from public, anon, authenticated;

drop trigger if exists hospital_settings_sync_reminders on public.hospital_settings;
create trigger hospital_settings_sync_reminders
  before update on public.hospital_settings
  for each row execute function public.sync_reminder_switches();

-- Settings changes are already audited by audit_hospital_config_change
-- (it diffs the whole row, so the new columns are covered).

-- -------------------------------------------------------------------------
-- 6. Check-in closes N minutes before the end
-- -------------------------------------------------------------------------
-- Same signature and body as 20261129000100_visit_queue.sql, except check-in
-- closes at session end minus check_in_closes_minutes (and CHECK_IN_CLOSED
-- returns closed_at). checked_in_by is stamped by its trigger.
create or replace function public.check_in_visit(
  p_appointment_id uuid,
  p_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_appt public.appointments%rowtype;
  v_session public.clinic_sessions%rowtype;
  v_staff boolean;
  v_now timestamp := public.hospital_now();
  v_opens_minutes int;
  v_closes_minutes int;
  v_closes_at timestamp;
  v_number int;
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'code', 'NOT_AUTHENTICATED');
  end if;
  perform public.assert_active_caller();

  select * into v_appt from public.appointments where id = p_appointment_id;
  if not found then
    return jsonb_build_object('success', false, 'code', 'NOT_FOUND');
  end if;
  v_staff := public.is_visit_staff(v_appt);
  if not v_staff and public.appointment_manager_for(v_appt, v_uid) is distinct from 'patient' then
    return jsonb_build_object('success', false, 'code', 'FORBIDDEN');
  end if;
  if v_appt.session_id is null or v_appt.status <> 'confirmed' then
    return jsonb_build_object('success', false, 'code', 'NOT_MODIFIABLE');
  end if;

  -- The session lock serialises queue numbers.
  select * into v_session from public.clinic_sessions where id = v_appt.session_id for update;
  select * into v_appt from public.appointments where id = p_appointment_id for update;
  if v_appt.status <> 'confirmed' then
    return jsonb_build_object('success', false, 'code', 'NOT_MODIFIABLE');
  end if;

  if v_appt.checked_in_at is not null then
    return jsonb_build_object(
      'success', true,
      'already', true,
      'queue_number', v_appt.queue_number,
      'position', public.queue_position(v_appt)
    );
  end if;

  if not v_staff then
    if upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))
       is distinct from (select c.code from public.check_in_secret c where c.id = 1) then
      return jsonb_build_object('success', false, 'code', 'WRONG_CODE');
    end if;
  end if;

  select coalesce(s.check_in_opens_minutes, 120), coalesce(s.check_in_closes_minutes, 0)
  into v_opens_minutes, v_closes_minutes
  from public.hospital_settings s where s.id = 1;
  v_closes_at := (v_session.session_date + v_session.end_time)
                 - make_interval(mins => coalesce(v_closes_minutes, 0));

  if v_session.status <> 'scheduled' then
    return jsonb_build_object('success', false, 'code', 'SESSION_UNAVAILABLE');
  end if;
  if v_now >= v_closes_at then
    return jsonb_build_object('success', false, 'code', 'CHECK_IN_CLOSED', 'closed_at', v_closes_at);
  end if;
  if v_now < (v_session.session_date + v_session.start_time)
               - make_interval(mins => coalesce(v_opens_minutes, 120)) then
    return jsonb_build_object(
      'success', false,
      'code', 'CHECK_IN_NOT_OPEN',
      'opens_at', (v_session.session_date + v_session.start_time)
                  - make_interval(mins => coalesce(v_opens_minutes, 120))
    );
  end if;

  select coalesce(max(a.queue_number), 0) + 1 into v_number
  from public.appointments a
  where a.session_id = v_session.id;

  update public.appointments
  set checked_in_at = now(), queue_number = v_number
  where id = p_appointment_id
  returning * into v_appt;

  return jsonb_build_object(
    'success', true,
    'already', false,
    'queue_number', v_number,
    'position', public.queue_position(v_appt)
  );
end;
$$;

-- Same signature and body as 20261129000100_visit_queue.sql, plus
-- check_in_closes_at.
create or replace function public.get_queue_status(p_appointment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_appt public.appointments%rowtype;
  v_session public.clinic_sessions%rowtype;
  v_opens_minutes int;
  v_closes_minutes int;
  v_waiting int;
  v_serving int;
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'code', 'NOT_AUTHENTICATED');
  end if;
  perform public.assert_active_caller();

  select * into v_appt from public.appointments where id = p_appointment_id;
  if not found then
    return jsonb_build_object('success', false, 'code', 'NOT_FOUND');
  end if;
  if public.appointment_manager_for(v_appt, v_uid) is null and not public.is_visit_staff(v_appt) then
    return jsonb_build_object('success', false, 'code', 'FORBIDDEN');
  end if;
  if v_appt.session_id is null then
    return jsonb_build_object('success', false, 'code', 'NOT_MODIFIABLE');
  end if;

  select * into v_session from public.clinic_sessions where id = v_appt.session_id;
  select coalesce(s.check_in_opens_minutes, 120), coalesce(s.check_in_closes_minutes, 0)
  into v_opens_minutes, v_closes_minutes
  from public.hospital_settings s where s.id = 1;

  select count(*)::int into v_waiting
  from public.appointments a
  where a.session_id = v_appt.session_id
    and a.status = 'confirmed'
    and a.checked_in_at is not null
    and a.called_at is null;

  select max(a.queue_number) into v_serving
  from public.appointments a
  where a.session_id = v_appt.session_id
    and a.called_at is not null;

  return jsonb_build_object(
    'success', true,
    'status', v_appt.status,
    'checked_in_at', v_appt.checked_in_at,
    'queue_number', v_appt.queue_number,
    'called_at', v_appt.called_at,
    'position', public.queue_position(v_appt),
    'waiting', v_waiting,
    'now_serving', v_serving,
    'check_in_opens_at', (v_session.session_date + v_session.start_time)
                         - make_interval(mins => coalesce(v_opens_minutes, 120)),
    'check_in_closes_at', (v_session.session_date + v_session.end_time)
                          - make_interval(mins => coalesce(v_closes_minutes, 0)),
    'session_ends_at', v_session.session_date + v_session.end_time,
    'hospital_now', public.hospital_now()
  );
end;
$$;

revoke execute on function public.check_in_visit(uuid, text) from public, anon;
grant execute on function public.check_in_visit(uuid, text) to authenticated;
revoke execute on function public.get_queue_status(uuid) from public, anon;
grant execute on function public.get_queue_status(uuid) to authenticated;

-- -------------------------------------------------------------------------
-- 7. Housekeeping: separate reminder switches, reminder summary entries
-- -------------------------------------------------------------------------
-- Same signature, body and result as 20261129000200_reminders_and_waitlist.sql,
-- except each reminder kind has its own switch and a run that sends
-- reminders logs one entry per kind with the count. Automatic seen /
-- no-show entries come from the appointments trigger.
create or replace function public.run_visit_housekeeping()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.hospital_settings%rowtype;
  v_now timestamp := public.hospital_now();
  v_hour int := extract(hour from public.hospital_now())::int;
  v_today date := public.hospital_now()::date;
  v_evening int := 0;
  v_morning int := 0;
  v_no_shows int := 0;
  v_expired int := 0;
  r record;
begin
  select * into v_settings from public.hospital_settings where id = 1;

  -- Evening before: from the configured hour, for three hours (not at
  -- night). Skips bookings made in the last hour (they just got a
  -- confirmation).
  if coalesce(v_settings.reminder_evening_enabled, true)
     and v_hour >= coalesce(v_settings.reminder_evening_hour, 18)
     and v_hour < coalesce(v_settings.reminder_evening_hour, 18) + 3 then
    for r in
      select a.id, public.appointment_patient_recipient(a) as recipient
      from public.appointments a
      join public.clinic_sessions s on s.id = a.session_id
      where a.status = 'confirmed'
        and s.status = 'scheduled'
        and a.appointment_date = v_today + 1
        and a.reminder_day_before_at is null
        and a.created_at < now() - interval '1 hour'
      for update of a skip locked
    loop
      update public.appointments set reminder_day_before_at = now() where id = r.id;
      perform public.enqueue_notification_deliveries(r.id, r.recipient, 'reminder_day_before');
      v_evening := v_evening + 1;
    end loop;
  end if;

  -- Morning of the visit: from the configured hour until the session starts.
  if coalesce(v_settings.reminder_morning_enabled, true)
     and v_hour >= coalesce(v_settings.reminder_morning_hour, 7) then
    for r in
      select a.id, public.appointment_patient_recipient(a) as recipient
      from public.appointments a
      join public.clinic_sessions s on s.id = a.session_id
      where a.status = 'confirmed'
        and s.status = 'scheduled'
        and a.appointment_date = v_today
        and (s.session_date + s.start_time) > v_now
        and a.checked_in_at is null
        and a.reminder_same_day_at is null
        and a.created_at < now() - interval '1 hour'
      for update of a skip locked
    loop
      update public.appointments set reminder_same_day_at = now() where id = r.id;
      perform public.enqueue_notification_deliveries(r.id, r.recipient, 'reminder_same_day');
      v_morning := v_morning + 1;
    end loop;
  end if;

  if v_evening > 0 then
    perform public.log_activity('automatic', 'reminders_sent', 'hospital', null,
      jsonb_build_object('kind', 'evening', 'count', v_evening, 'visit_date', v_today + 1), null);
  end if;
  if v_morning > 0 then
    perform public.log_activity('automatic', 'reminders_sent', 'hospital', null,
      jsonb_build_object('kind', 'morning', 'count', v_morning, 'visit_date', v_today), null);
  end if;

  -- Session over (+ grace): close every visit still open.
  if coalesce(v_settings.auto_no_show, true) then
    -- Called in but never marked done: the doctor saw them.
    update public.appointments a
    set status = 'completed'
    from public.clinic_sessions s
    where s.id = a.session_id
      and s.status = 'scheduled'
      and a.status = 'confirmed'
      and a.called_at is not null
      and (s.session_date + s.end_time)
          + make_interval(mins => coalesce(v_settings.no_show_after_minutes, 30)) <= v_now
      and s.session_date >= v_today - 7;

    -- Booked (or checked in and never called): no-show.
    with missed as (
      update public.appointments a
      set status = 'no_show'
      from public.clinic_sessions s
      where s.id = a.session_id
        and s.status = 'scheduled'
        and a.status = 'confirmed'
        and a.called_at is null
        and (s.session_date + s.end_time)
            + make_interval(mins => coalesce(v_settings.no_show_after_minutes, 30)) <= v_now
        -- Only recent sessions: never rewrite old history in bulk.
        and s.session_date >= v_today - 7
      returning a.id
    )
    select count(*) into v_no_shows from missed;
  end if;

  -- Waitlists of sessions that have started or were cancelled.
  with closed as (
    update public.session_waitlist w
    set status = 'expired', updated_at = now()
    from public.clinic_sessions s
    where s.id = w.session_id
      and w.status = 'waiting'
      and (s.status <> 'scheduled' or (s.session_date + s.start_time) <= v_now)
    returning w.id
  )
  select count(*) into v_expired from closed;

  return jsonb_build_object(
    'reminders_evening', v_evening,
    'reminders_morning', v_morning,
    'no_shows', v_no_shows,
    'waitlist_expired', v_expired
  );
end;
$$;

revoke execute on function public.run_visit_housekeeping() from public, anon, authenticated;

-- -------------------------------------------------------------------------
-- 8. Access needs (shown to reception)
-- -------------------------------------------------------------------------
-- Covered by the existing beneficiaries policies: the account holder reads
-- and writes it ("Account holders manage beneficiaries"), admins read every
-- row, doctors read the people booked with them.
alter table public.beneficiaries add column if not exists access_needs text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'beneficiaries_access_needs_length') then
    alter table public.beneficiaries
      add constraint beneficiaries_access_needs_length check (char_length(access_needs) <= 200);
  end if;
end;
$$;

-- -------------------------------------------------------------------------
-- 9. Reception queue (staff)
-- -------------------------------------------------------------------------
-- Every live booking in one session (cancelled ones left out), for an admin
-- or the session's doctor. queue_state:
--   with_doctor  confirmed, called in
--   waiting      confirmed, checked in, not called
--   not_arrived  pending/confirmed, not checked in
--   seen         completed
--   no_show      no_show
-- Sorted in that order; waiting / with_doctor by queue number (arrival),
-- the rest by name. holder_name is set for family members ("booked by").
-- checked_in_by_staff: someone other than the account checked them in.
create or replace function public.staff_session_queue(p_session_id uuid)
returns table (
  appointment_id uuid,
  queue_state text,
  status text,
  queue_number int,
  checked_in_at timestamptz,
  called_at timestamptz,
  finished_at timestamptz,
  checked_in_by uuid,
  checked_in_by_staff boolean,
  beneficiary_id uuid,
  patient_name text,
  dob date,
  year_of_birth int,
  relationship text,
  account_holder_id uuid,
  holder_name text,
  access_needs text,
  source text
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_doctor uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_caller();

  select s.doctor_id into v_doctor from public.clinic_sessions s where s.id = p_session_id;
  if not found then
    return;
  end if;
  if not public.can_manage_doctor_sessions(v_doctor) then
    raise exception 'Only staff for this session can see its queue.' using errcode = '42501';
  end if;

  return query
  with q as (
    select
      a.*,
      case
        when a.status = 'completed' then 'seen'
        when a.status = 'no_show' then 'no_show'
        when a.status = 'confirmed' and a.called_at is not null then 'with_doctor'
        when a.status = 'confirmed' and a.checked_in_at is not null then 'waiting'
        else 'not_arrived'
      end as state
    from public.appointments a
    where a.session_id = p_session_id
      and a.status <> 'cancelled'
  )
  select
    q.id,
    q.state,
    q.status,
    q.queue_number,
    q.checked_in_at,
    q.called_at,
    q.finished_at,
    q.checked_in_by,
    q.checked_in_by is not null
      and q.checked_in_by is distinct from q.account_holder_id
      and q.checked_in_by is distinct from q.patient_id,
    q.beneficiary_id,
    coalesce(b.display_name, hp.full_name, 'Patient'),
    b.dob,
    extract(year from b.dob)::int,
    b.relationship,
    coalesce(q.account_holder_id, q.patient_id),
    case when b.relationship is distinct from 'self' then hp.full_name end,
    b.access_needs,
    q.source
  from q
  left join public.beneficiaries b on b.id = q.beneficiary_id
  left join public.profiles hp on hp.id = coalesce(q.account_holder_id, q.patient_id)
  order by
    case q.state
      when 'with_doctor' then 0 when 'waiting' then 1 when 'not_arrived' then 2
      when 'seen' then 3 else 4
    end,
    case when q.state in ('with_doctor', 'waiting') then q.queue_number end,
    coalesce(b.display_name, hp.full_name),
    q.id;
end;
$$;

revoke execute on function public.staff_session_queue(uuid) from public, anon;
grant execute on function public.staff_session_queue(uuid) to authenticated;

-- -------------------------------------------------------------------------
-- 10. Activity feed (admin)
-- -------------------------------------------------------------------------
-- Newest first, optionally one category. Names are looked up now:
--   actor_name / actor_role  who did it (null actor = the system)
--   target_name              the account, for target_type 'profile'
--   patient_name             metadata.beneficiary_id
--   doctor_name              metadata.doctor_id
-- A name is null when the person's record no longer exists.
create or replace function public.admin_activity(
  p_category text default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id uuid,
  created_at timestamptz,
  category text,
  action text,
  actor_id uuid,
  actor_name text,
  actor_role text,
  target_type text,
  target_id uuid,
  target_name text,
  patient_name text,
  doctor_name text,
  metadata jsonb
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
    raise exception 'Only administrators can read activity.' using errcode = '42501';
  end if;
  if p_category is not null
     and p_category not in ('check_in', 'booking', 'session', 'staff', 'accounts', 'settings', 'automatic') then
    raise exception 'Unknown category: %', p_category using errcode = '22023';
  end if;

  return query
  with page as (
    select l.*
    from public.admin_audit_log l
    where p_category is null or l.category = p_category
    order by l.created_at desc, l.id desc
    limit greatest(1, least(coalesce(p_limit, 50), 200))
    offset greatest(0, coalesce(p_offset, 0))
  ),
  ids as (
    select
      page.*,
      case when page.metadata->>'beneficiary_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (page.metadata->>'beneficiary_id')::uuid end as m_beneficiary,
      case when page.metadata->>'doctor_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (page.metadata->>'doctor_id')::uuid end as m_doctor
    from page
  )
  select
    i.id,
    i.created_at,
    i.category,
    i.action,
    i.actor_id,
    ap.full_name,
    ap.role,
    i.target_type,
    i.target_id,
    tp.full_name,
    b.display_name,
    dp.full_name,
    i.metadata
  from ids i
  left join public.profiles ap on ap.id = i.actor_id
  left join public.profiles tp on i.target_type = 'profile' and tp.id = i.target_id
  left join public.beneficiaries b on b.id = i.m_beneficiary
  left join public.profiles dp on dp.id = i.m_doctor
  order by i.created_at desc, i.id desc;
end;
$$;

revoke execute on function public.admin_activity(text, int, int) from public, anon;
grant execute on function public.admin_activity(text, int, int) to authenticated;
