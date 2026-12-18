-- Behavioural tests for the migration chain. Any FAIL aborts (ON_ERROR_STOP).
\set ON_ERROR_STOP 1
set client_min_messages = notice;

create schema t;
grant usage on schema t to public;
create function t.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(cond, false) then raise exception 'FAIL: %', msg; end if;
  raise notice 'PASS: %', msg;
end $$;
grant execute on function t.ok(boolean, text) to public;

-- Users. P/Q patients, D future doctor, A admin, X tries to sign up as admin.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'p@x.test', '{"full_name":"Pat"}'),
  ('00000000-0000-0000-0000-0000000000a2', 'q@x.test', '{"full_name":"Quinn"}'),
  ('00000000-0000-0000-0000-0000000000d1', 'd@x.test', '{"full_name":"Doc"}'),
  ('00000000-0000-0000-0000-0000000000ad', 'a@x.test', '{"full_name":"Admin"}'),
  ('00000000-0000-0000-0000-0000000000ee', 'x@x.test', '{"full_name":"Evil","role":"admin"}');

select t.ok((select role from public.profiles where id = '00000000-0000-0000-0000-0000000000ee') = 'patient',
  'sign-up metadata role=admin is ignored (profile is patient)');

-- Bootstrap admin as the DB owner (RUNBOOK §3 path).
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000ad';
select t.ok((select role from public.profiles where id = '00000000-0000-0000-0000-0000000000ad') = 'admin',
  'owner (SQL editor) can promote the first admin');

-- Older sections book up to 91 days ahead; the booking window is tested on its own below.
update public.hospital_settings set booking_window_days = 365 where id = 1;

-- ---------------------------------------------------------------- patient P
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;

do $$ begin
  begin
    update public.profiles set role = 'admin' where id = auth.uid();
    raise exception 'FAIL: patient changed own role';
  exception when insufficient_privilege then raise notice 'PASS: patient cannot set own role=admin'; end;
  begin
    update public.profiles set is_active = false where id = auth.uid();
    raise exception 'FAIL: patient changed own is_active';
  exception when insufficient_privilege then raise notice 'PASS: patient cannot change own is_active'; end;
end $$;

update public.profiles set full_name = 'Pat Renamed', phone = '+15551234567' where id = auth.uid();
select t.ok((select full_name from public.profiles where id = auth.uid()) = 'Pat Renamed',
  'patient can still edit own name/phone');

insert into public.beneficiaries (id, account_holder_id, display_name, relationship, dob, gender)
values ('00000000-0000-0000-0000-0000000000b1', auth.uid(), 'Pat', 'self', '1990-01-01', 'female');

do $$ begin
  begin
    perform public.log_admin_audit('fake', 'profile', auth.uid(), '{}');
    raise exception 'FAIL: authenticated could call log_admin_audit';
  exception when insufficient_privilege then raise notice 'PASS: log_admin_audit not callable by authenticated'; end;
  begin
    perform public.enqueue_notification_deliveries(null, auth.uid(), 'visit_confirmed');
    raise exception 'FAIL: authenticated could call enqueue_notification_deliveries';
  exception when insufficient_privilege then raise notice 'PASS: enqueue_notification_deliveries not callable by authenticated'; end;
end $$;

-- ---------------------------------------------------------------- patient Q
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"q@x.test","role":"authenticated"}', false);
set role authenticated;
insert into public.beneficiaries (id, account_holder_id, display_name, relationship, dob, gender)
values ('00000000-0000-0000-0000-0000000000b2', auth.uid(), 'Quinn', 'self', '1991-01-01', 'male');

-- ---------------------------------------------------------------- admin creates invite
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
insert into public.doctor_invites (code, email, specialty, created_by)
values ('INVITE01', 'D@X.test', 'Cardiology', auth.uid());
select t.ok((select count(*) from public.admin_audit_log
             where action = 'user_invited' and metadata->>'method' = 'code' and metadata->>'role' = 'doctor') = 1,
  'audit trigger still logs invite creation (admin)');

-- ---------------------------------------------------------------- Q tries to steal the invite
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"q@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((select count(*) from public.doctor_invites) = 0, 'non-admin cannot read doctor_invites');
select t.ok((public.claim_doctor_invite('invite01')->>'success')::boolean = false,
  'claiming an invite issued to another email fails');
select t.ok((select role from public.profiles where id = auth.uid()) = 'patient', 'Q is still a patient');

-- ---------------------------------------------------------------- D claims (case-insensitive email + code)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.claim_doctor_invite(' invite01 ')->>'success')::boolean, 'invited email can claim invite');
select t.ok((select role from public.profiles where id = auth.uid()) = 'doctor', 'claim promotes to doctor');
select t.ok((public.claim_doctor_invite('INVITE01')->>'success')::boolean = false, 'invite cannot be claimed twice');

do $$ begin
  begin
    update public.doctors set is_active = false where id = auth.uid();
    raise exception 'FAIL: doctor toggled own is_active';
  exception when insufficient_privilege then raise notice 'PASS: doctor cannot change own doctors.is_active'; end;
end $$;
update public.doctors set bio = 'Heart doctor' where id = auth.uid();
select t.ok((select bio from public.doctors where id = auth.uid()) = 'Heart doctor', 'doctor can edit own bio');

-- ---------------------------------------------------------------- booking (clinic sessions)
-- Afternoon sessions far ahead, so the later "earliest open session" tests
-- (morning sessions from +7 days) are unaffected.
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.clinic_sessions (id, doctor_id, session_date, start_time, end_time, capacity) values
  ('00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000000d1', current_date + 90, '15:00', '17:00', 5),
  ('00000000-0000-0000-0000-0000000005a2', '00000000-0000-0000-0000-0000000000d1', current_date + 91, '15:00', '17:00', 5);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  begin
    insert into public.appointments (patient_id, account_holder_id, beneficiary_id, doctor_id, session_id, appointment_date, start_time, status)
    values (auth.uid(), auth.uid(), '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000d1',
            '00000000-0000-0000-0000-0000000005a1', current_date + 90, '15:00', 'confirmed');
    raise exception 'FAIL: patient inserted appointment directly';
  exception when insufficient_privilege then raise notice 'PASS: patient cannot insert appointments directly'; end;
end $$;

select t.ok(public.book_session('00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000000b2')->>'code' = 'FORBIDDEN',
  'P cannot book for Q''s beneficiary');

create temp table r as
  select public.book_session('00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000000b1', 'checkup') as res;
grant select on r to public;
select t.ok(((select res from r)->>'success')::boolean, 'P books a session via RPC');

reset role;
select t.ok((select count(*) from public.notification_deliveries) = 3,
  'booking trigger still enqueues notifications (3 rows) despite revoked EXECUTE');

-- P tries to change their booking directly: no UPDATE policy for patients → 0 rows.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
do $$ declare n int; begin
  update public.appointments set status = 'cancelled' where account_holder_id = auth.uid();
  get diagnostics n = row_count;
  perform t.ok(n = 0, 'patient cannot update appointments directly');
end $$;

-- ---------------------------------------------------------------- doctor actions (update guard)
-- A pending booking from before sessions, to test status transitions.
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.appointments (id, patient_id, account_holder_id, beneficiary_id, doctor_id, appointment_date, start_time, status)
values ('00000000-0000-0000-0000-0000000000f0', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1',
        '00000000-0000-0000-0000-0000000000d1', current_date + 2, '10:00', 'pending');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  begin
    update public.appointments set status = 'completed' where id = '00000000-0000-0000-0000-0000000000f0';
    raise exception 'FAIL: pending -> completed allowed';
  exception when insufficient_privilege then raise notice 'PASS: doctor cannot complete a pending visit'; end;
  begin
    update public.appointments set appointment_date = current_date + 5 where id = '00000000-0000-0000-0000-0000000000f0';
    raise exception 'FAIL: doctor moved appointment directly';
  exception when insufficient_privilege then raise notice 'PASS: doctor cannot move an appointment directly'; end;
  begin
    update public.appointments set video_url = 'javascript:alert(1)' where id = '00000000-0000-0000-0000-0000000000f0';
    raise exception 'FAIL: non-https video url accepted';
  exception when invalid_parameter_value then raise notice 'PASS: video_url must be https'; end;
end $$;
update public.appointments set status = 'confirmed', video_url = 'https://meet.example/abc'
where id = '00000000-0000-0000-0000-0000000000f0';
select t.ok((select status from public.appointments where id = '00000000-0000-0000-0000-0000000000f0') = 'confirmed',
  'doctor can confirm with an https video link');

-- ---------------------------------------------------------------- move + cancel
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.move_session_booking((select (res->>'appointment_id')::uuid from r), '00000000-0000-0000-0000-0000000005a2')->>'success')::boolean,
  'P moves the booking to another session');
select t.ok((select session_id from public.appointments where id = (select (res->>'appointment_id')::uuid from r)) = '00000000-0000-0000-0000-0000000005a2',
  'booking now belongs to the new session');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"q@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.cancel_appointment((select (res->>'appointment_id')::uuid from r))->>'code' = 'FORBIDDEN', 'Q cannot cancel P''s appointment');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.cancel_appointment((select (res->>'appointment_id')::uuid from r))->>'success')::boolean, 'P cancels own appointment');
select t.ok((select places_left from public.clinic_session_availability where session_id = '00000000-0000-0000-0000-0000000005a2') = 5,
  'cancelling frees the place');
select t.ok(public.cancel_appointment((select (res->>'appointment_id')::uuid from r))->>'code' = 'NOT_MODIFIABLE', 'cannot cancel twice');

-- ---------------------------------------------------------------- anon
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
do $$ begin
  begin
    perform public.log_admin_audit('fake', 'profile', null, '{}');
    raise exception 'FAIL: anon could call log_admin_audit';
  exception when insufficient_privilege then raise notice 'PASS: anon cannot call log_admin_audit'; end;
  begin
    perform public.cancel_appointment(gen_random_uuid());
    raise exception 'FAIL: anon could call cancel_appointment';
  exception when insufficient_privilege then raise notice 'PASS: anon cannot call booking RPCs'; end;
  begin
    perform 1 from public.doctor_next_open_session;
    raise exception 'FAIL: anon read next-open-session view';
  exception when insufficient_privilege then raise notice 'PASS: anon cannot read next-open-session view'; end;
end $$;
reset role;

-- ---------------------------------------------------------------- one "self" beneficiary per account
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  begin
    insert into public.beneficiaries (account_holder_id, display_name, relationship, dob, gender)
    values (auth.uid(), 'Pat again', 'self', '1990-01-01', 'female');
    raise exception 'FAIL: second self beneficiary accepted';
  exception when unique_violation then raise notice 'PASS: only one "self" beneficiary per account'; end;
end $$;
insert into public.beneficiaries (account_holder_id, display_name, relationship, dob, gender)
values (auth.uid(), 'Kid', 'child', '2015-01-01', 'male');
select t.ok((select count(*) from public.beneficiaries where account_holder_id = auth.uid()) = 2,
  'other relationships are unaffected');
reset role;

-- ---------------------------------------------------------------- account deactivation
-- Admin deactivates Q (through the app's normal path: an authenticated admin update).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000a2';
select t.ok((select is_active from public.profiles where id = '00000000-0000-0000-0000-0000000000a2') = false,
  'admin can deactivate an account');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"q@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((select count(*) from public.profiles where id = auth.uid()) = 1,
  'deactivated user can still read own profile (app shows "deactivated")');
select t.ok((select count(*) from public.beneficiaries) = 0, 'deactivated user cannot read own beneficiaries');
select t.ok((select count(*) from public.clinic_sessions) = 0, 'deactivated user cannot read sessions');
select t.ok((select count(*) from public.doctors) = 0, 'deactivated user cannot read doctors');
select t.ok((select count(*) from public.doctor_next_open_session) = 0, 'deactivated user sees nothing via next-open-session view');
do $$ declare n int; begin
  update public.profiles set full_name = 'Still here' where id = auth.uid();
  get diagnostics n = row_count;
  perform t.ok(n = 0, 'deactivated user cannot update own profile');
end $$;
do $$ begin
  begin
    perform public.book_session('00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000000b2');
    raise exception 'FAIL: deactivated user booked a session';
  exception when insufficient_privilege then raise notice 'PASS: deactivated user cannot book'; end;
  begin
    perform public.claim_doctor_invite('ANYTHING');
    raise exception 'FAIL: deactivated user called claim_doctor_invite';
  exception when insufficient_privilege then raise notice 'PASS: deactivated user cannot claim invites'; end;
end $$;

-- Deactivated doctor loses doctor powers too.
reset role;
update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000d1';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
do $$ declare n int; begin
  update public.appointments set status = 'confirmed' where doctor_id = auth.uid();
  get diagnostics n = row_count;
  perform t.ok(n = 0, 'deactivated doctor cannot update appointments');
  perform public.create_clinic_sessions(auth.uid(), current_date + 3, 1,
    array[extract(dow from current_date + 3)::int], '11:00', '11:30', 5);
  raise exception 'FAIL: deactivated doctor created a session';
exception when insufficient_privilege then
  raise notice 'PASS: deactivated doctor cannot create sessions';
end $$;

-- Reactivation restores access.
reset role;
update public.profiles set is_active = true
where id in ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000d1');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"q@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((select count(*) from public.beneficiaries) = 1, 'reactivated user regains access');
reset role;

-- ---------------------------------------------------------------- account deletion
-- R: a patient with a family member, an upcoming session booking, an older
-- upcoming booking without a session (its doctor is notified), a past visit
-- and notification preferences.
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a3', 'r@x.test', '{"full_name":"Remy"}');
insert into public.beneficiaries (id, account_holder_id, display_name, relationship, dob, gender) values
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000a3', 'Remy', 'self', '1985-01-01', 'female'),
  ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000a3', 'Remy Jr', 'child', '2016-01-01', 'male');
insert into public.clinic_sessions (id, doctor_id, session_date, start_time, end_time, capacity) values
  ('00000000-0000-0000-0000-0000000005a3', '00000000-0000-0000-0000-0000000000d1', current_date + 92, '15:00', '17:00', 2);
insert into public.appointments (id, patient_id, account_holder_id, beneficiary_id, doctor_id, session_id, appointment_date, start_time, status) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a3',
   '00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000d1', null, current_date + 5, '09:00', 'confirmed'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a3',
   '00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000d1', null, current_date - 5, '09:00', 'completed'),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a3',
   '00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000005a3', current_date + 92, '15:00', 'confirmed');
insert into public.notification_preferences (user_id, email_opt_in) values
  ('00000000-0000-0000-0000-0000000000a3', true);

set role anon;
do $$ begin
  begin
    perform public.delete_my_account();
    raise exception 'FAIL: anon called delete_my_account';
  exception when insufficient_privilege then raise notice 'PASS: anon cannot call delete_my_account'; end;
end $$;
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.delete_my_account()->>'code' = 'STAFF_ACCOUNT', 'doctor cannot self-delete (would cascade to other patients'' visits)');
reset role;
select t.ok((select count(*) from public.doctors where id = '00000000-0000-0000-0000-0000000000d1') = 1, 'doctor row untouched');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","email":"r@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.delete_my_account()->>'cancelled_visits')::int = 2, 'patient deletes own account; both upcoming visits cancelled');
reset role;
select set_config('request.jwt.claims', '', false);

select t.ok(not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-0000000000a3'), 'auth user deleted');
select t.ok(not exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-0000000000a3'), 'profile deleted');
select t.ok(not exists (select 1 from public.beneficiaries where account_holder_id = '00000000-0000-0000-0000-0000000000a3'), 'family members deleted');
select t.ok(not exists (select 1 from public.appointments where id in ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000f3')),
  'upcoming and past appointments deleted');
select t.ok(not exists (select 1 from public.notification_preferences where user_id = '00000000-0000-0000-0000-0000000000a3'), 'notification preferences deleted');
select t.ok(not exists (select 1 from public.notification_deliveries where recipient_id = '00000000-0000-0000-0000-0000000000a3'),
  'deleted patient''s own notifications removed');
select t.ok(not exists (select 1 from public.appointments where session_id = '00000000-0000-0000-0000-0000000005a3'),
  'the session place is free again');
select t.ok((select count(*) from public.notification_deliveries
             where recipient_id = '00000000-0000-0000-0000-0000000000d1'
               and event_type = 'visit_cancelled'
               and appointment_id is null
               and payload->>'startTime' like '09:00%'
               and payload->>'patientName' = 'Remy') = 3,
  'doctor of the older booking still gets "visit cancelled" (3 channels) with visit details in payload');

-- ---------------------------------------------------------------- clinic sessions
-- D = doctor, P (b1 + "Kid") and Q (b2) = patients, AD = admin.
reset role;
select set_config('request.jwt.claims', '', false);
create temp table s_ids (k text primary key, id uuid);
grant all on s_ids to public;
-- Make "today" agree between current_date (used below) and hospital_now().
update public.hospital_settings set time_zone = current_setting('TimeZone') where id = 1;

-- Patients cannot create sessions.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.create_clinic_sessions('00000000-0000-0000-0000-0000000000d1', current_date + 7, 1,
  array[extract(dow from current_date + 7)::int], '09:00', '12:00', 2)->>'code' = 'FORBIDDEN',
  'patient cannot create clinic sessions');
reset role;

-- Doctor creates a weekly session for 2 weeks (capacity 2).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.create_clinic_sessions('00000000-0000-0000-0000-0000000000d1', current_date + 7, 2,
  array[extract(dow from current_date + 7)::int], '09:00', '12:00', 2)->>'created')::int = 2,
  'doctor creates 2 weekly sessions');
select t.ok((public.create_clinic_sessions('00000000-0000-0000-0000-0000000000d1', current_date + 7, 2,
  array[extract(dow from current_date + 7)::int], '10:00', '11:00', 5)->>'skipped')::int = 2,
  'overlapping sessions on the same day are skipped');
select t.ok(public.create_clinic_sessions('00000000-0000-0000-0000-0000000000d1', current_date + 7, 1,
  array[1], '12:00', '09:00', 2)->>'code' = 'INVALID_INPUT',
  'end time before start time is rejected');
select t.ok(public.create_clinic_sessions('00000000-0000-0000-0000-0000000000d1', current_date - 1, 1,
  array[1], '09:00', '12:00', 2)->>'code' = 'INVALID_INPUT',
  'sessions cannot start in the past');
do $$ begin
  begin
    insert into public.clinic_sessions (doctor_id, session_date, start_time, end_time, capacity)
    values (auth.uid(), current_date + 30, '09:00', '10:00', 5);
    raise exception 'FAIL: doctor inserted a session directly';
  exception when insufficient_privilege then raise notice 'PASS: sessions can only be created through the RPC'; end;
end $$;
insert into s_ids
select 'S' || row_number() over (order by session_date), id
from public.clinic_sessions
where doctor_id = auth.uid() and start_time = '09:00' and session_date >= current_date + 7;
reset role;

-- P books S1 for themselves; duplicate and someone else's family member are refused.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((select places_left from public.clinic_session_availability where session_id = (select id from s_ids where k = 'S1')) = 2,
  'patient sees places left before booking');
insert into s_ids
select 'P1', (public.book_session((select id from s_ids where k = 'S1'), '00000000-0000-0000-0000-0000000000b1', 'cough')->>'appointment_id')::uuid;
select t.ok((select status from public.appointments where id = (select id from s_ids where k = 'P1')) = 'confirmed',
  'session booking is confirmed straight away');
select t.ok(public.book_session((select id from s_ids where k = 'S1'), '00000000-0000-0000-0000-0000000000b1')->>'code' = 'ALREADY_BOOKED',
  'same person cannot book the same session twice');
select t.ok(public.book_session((select id from s_ids where k = 'S1'), '00000000-0000-0000-0000-0000000000b2')->>'code' = 'FORBIDDEN',
  'cannot book for another account''s family member');
select t.ok(public.book_session((select id from s_ids where k = 'S1'), '00000000-0000-0000-0000-0000000000b1', repeat('x', 201))->>'code' = 'INVALID_INPUT',
  'reason longer than 200 characters is rejected');
reset role;

-- Q takes the last place; P's child is then refused.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"q@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.book_session((select id from s_ids where k = 'S1'), '00000000-0000-0000-0000-0000000000b2')->>'success')::boolean,
  'second patient books the last place');
select t.ok((select places_left from public.clinic_session_availability where session_id = (select id from s_ids where k = 'S1')) = 0
  and not (select is_bookable from public.clinic_session_availability where session_id = (select id from s_ids where k = 'S1')),
  'full session shows 0 places and is not bookable');
select t.ok(public.move_session_booking((select id from s_ids where k = 'P1'), (select id from s_ids where k = 'S2'))->>'code' = 'FORBIDDEN',
  'patient cannot move someone else''s booking');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.book_session((select id from s_ids where k = 'S1'),
  (select id from public.beneficiaries where account_holder_id = auth.uid() and relationship = 'child' limit 1))->>'code' = 'SESSION_FULL',
  'booking a full session is refused');

-- P moves to S2.
select t.ok((public.move_session_booking((select id from s_ids where k = 'P1'), (select id from s_ids where k = 'S2'))->>'success')::boolean,
  'patient moves own booking to another session');
select t.ok((select session_id from public.appointments where id = (select id from s_ids where k = 'P1')) = (select id from s_ids where k = 'S2')
  and (select appointment_date from public.appointments where id = (select id from s_ids where k = 'P1')) = current_date + 14,
  'move updates the session and the visit date');
select t.ok((select places_left from public.clinic_session_availability where session_id = (select id from s_ids where k = 'S1')) = 1,
  'moving frees a place in the old session');
reset role;

-- Notifications: patient gets "booked" + "rescheduled"; doctor gets nothing per patient.
select t.ok((select count(*) from public.notification_deliveries
             where appointment_id = (select id from s_ids where k = 'P1') and event_type = 'visit_booked'
               and recipient_id = '00000000-0000-0000-0000-0000000000a1') = 3,
  'patient is sent "visit booked" (3 channels)');
select t.ok((select count(*) from public.notification_deliveries
             where appointment_id = (select id from s_ids where k = 'P1') and event_type = 'visit_rescheduled') = 3,
  'patient is sent "visit rescheduled" after a move');
select t.ok(not exists (select 1 from public.notification_deliveries
             where appointment_id = (select id from s_ids where k = 'P1')
               and recipient_id = '00000000-0000-0000-0000-0000000000d1'),
  'doctor is not messaged per patient for session bookings');

-- Clients can't change session_id directly.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  begin
    update public.appointments set session_id = (select id from s_ids where k = 'S1')
    where id = (select id from s_ids where k = 'P1');
    raise exception 'FAIL: doctor changed session_id directly';
  exception when insufficient_privilege then raise notice 'PASS: session_id can only change through move_session_booking'; end;
end $$;

-- Doctor cancels S2 (P is booked): booking cancelled, patient notified.
select t.ok((public.cancel_clinic_session((select id from s_ids where k = 'S2'), 'Conference')->>'cancelled_bookings')::int = 1,
  'cancelling a session cancels its bookings');
select t.ok((select status from public.appointments where id = (select id from s_ids where k = 'P1')) = 'cancelled'
  and (select status from public.clinic_sessions where id = (select id from s_ids where k = 'S2')) = 'cancelled',
  'booking and session are both cancelled');
select t.ok(public.cancel_clinic_session((select id from s_ids where k = 'S2'))->>'code' = 'NOT_MODIFIABLE',
  'a cancelled session cannot be cancelled again');

-- An empty session is removed instead of cancelled.
select t.ok((public.create_clinic_sessions(auth.uid(), current_date + 40, 1,
  array[extract(dow from current_date + 40)::int], '14:00', '15:00', 3)->>'created')::int = 1, 'doctor creates a one-off session');
select t.ok((public.cancel_clinic_session((select id from public.clinic_sessions
  where doctor_id = auth.uid() and session_date = current_date + 40))->>'removed')::boolean,
  'cancelling an unbooked session removes it');

-- Not accepting bookings blocks new bookings.
update public.doctors set is_accepting_bookings = false where id = auth.uid();
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.book_session((select id from s_ids where k = 'S1'),
  (select id from public.beneficiaries where account_holder_id = auth.uid() and relationship = 'child' limit 1))->>'code' = 'DOCTOR_UNAVAILABLE',
  'doctor not accepting bookings: booking refused');
select t.ok(public.book_session((select id from s_ids where k = 'S2'), '00000000-0000-0000-0000-0000000000b1')->>'code' = 'SESSION_UNAVAILABLE',
  'cancelled session cannot be booked');
select t.ok(public.cancel_clinic_session((select id from s_ids where k = 'S1'))->>'code' = 'FORBIDDEN',
  'patient cannot cancel a session');
reset role;
update public.doctors set is_accepting_bookings = true where id = '00000000-0000-0000-0000-0000000000d1';

-- A session that has already ended cannot be booked.
insert into public.clinic_sessions (id, doctor_id, session_date, start_time, end_time, capacity)
values ('00000000-0000-0000-0000-0000000005e0', '00000000-0000-0000-0000-0000000000d1', current_date - 1, '09:00', '10:00', 5);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.book_session('00000000-0000-0000-0000-0000000005e0', '00000000-0000-0000-0000-0000000000b1')->>'code' = 'SESSION_UNAVAILABLE',
  'ended session cannot be booked');
select t.ok((select session_id from public.doctor_next_open_session where doctor_id = '00000000-0000-0000-0000-0000000000d1')
  = (select id from s_ids where k = 'S1'),
  'next open session is the earliest bookable one (skips ended and cancelled)');
reset role;

-- Admin can manage any doctor's sessions; anon can't book.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.create_clinic_sessions('00000000-0000-0000-0000-0000000000d1', current_date + 50, 1,
  array[extract(dow from current_date + 50)::int], '09:00', '10:00', 4)->>'created')::int = 1,
  'admin creates a session for a doctor');
reset role;
set role anon;
do $$ begin
  begin
    perform public.book_session(gen_random_uuid(), gen_random_uuid());
    raise exception 'FAIL: anon called book_session';
  exception when insufficient_privilege then raise notice 'PASS: anon cannot call book_session'; end;
  begin
    perform 1 from public.clinic_session_availability;
    raise exception 'FAIL: anon read session availability';
  exception when insufficient_privilege then raise notice 'PASS: anon cannot read session availability'; end;
end $$;
reset role;

-- Deactivated accounts see no availability.
update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000a2';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"q@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((select count(*) from public.clinic_session_availability) = 0, 'deactivated user sees no session availability');
select t.ok((select count(*) from public.clinic_sessions) = 0, 'deactivated user cannot read sessions');
reset role;
update public.profiles set is_active = true where id = '00000000-0000-0000-0000-0000000000a2';

-- ---------------------------------------------------------------- doctor department via invite
reset role;
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d2', 'd2@x.test', '{"full_name":"Doc Two"}');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
insert into public.doctor_invites (code, email, specialty, department, created_by)
values ('INVITE02', 'd2@x.test', 'Paediatrics', 'Children''s Clinic', auth.uid());
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d2","email":"d2@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.claim_doctor_invite('INVITE02')->>'success')::boolean, 'second doctor claims an invite with a department');
reset role;
select t.ok((select department from public.doctors where id = '00000000-0000-0000-0000-0000000000d2') = 'Children''s Clinic',
  'invite department is copied to the doctor');
select t.ok((select department from public.doctors where id = '00000000-0000-0000-0000-0000000000d1') = 'Outpatients',
  'invite without a department falls back to Outpatients');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
update public.doctors set department = 'Cardiology Unit' where id = '00000000-0000-0000-0000-0000000000d2';
select t.ok((select department from public.doctors where id = '00000000-0000-0000-0000-0000000000d2') = 'Cardiology Unit',
  'admin can change a doctor''s department');
reset role;

-- ---------------------------------------------------------------- session room + edits
-- S1 (capacity 2) currently holds Q's booking. Fill it with P's child.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.book_session((select id from s_ids where k = 'S1'),
  (select id from public.beneficiaries where account_holder_id = auth.uid() and relationship = 'child' limit 1))->>'success')::boolean,
  'P books the last place in S1 for their child');
select t.ok(public.update_clinic_session((select id from s_ids where k = 'S1'), 'Room 4', 5)->>'code' = 'FORBIDDEN',
  'patient cannot edit a session');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.update_clinic_session((select id from s_ids where k = 'S1'), 'Room 4', 1)->>'code' = 'CAPACITY_BELOW_BOOKED',
  'patient limit cannot go below places already booked');
select t.ok((public.update_clinic_session((select id from s_ids where k = 'S1'), '  Room 4 ', 3)->>'success')::boolean,
  'doctor sets room and raises the limit');
select t.ok((select room from public.clinic_session_availability where session_id = (select id from s_ids where k = 'S1')) = 'Room 4'
  and (select places_left from public.clinic_session_availability where session_id = (select id from s_ids where k = 'S1')) = 1,
  'availability shows the trimmed room and the new places left');
select t.ok(public.update_clinic_session((select id from s_ids where k = 'S2'), 'Room 1', 5)->>'code' = 'NOT_MODIFIABLE',
  'a cancelled session cannot be edited');
select t.ok((public.create_clinic_sessions(auth.uid(), current_date + 60, 1,
  array[extract(dow from current_date + 60)::int], '09:00', '10:00', 4, 'Room 9')->>'created')::int = 1,
  'sessions can be created with a room');
select t.ok((select room from public.clinic_sessions where doctor_id = auth.uid() and session_date = current_date + 60) = 'Room 9',
  'the room is stored on the session');
select t.ok(public.create_clinic_sessions(auth.uid(), current_date + 61, 1,
  array[extract(dow from current_date + 61)::int], '09:00', '10:00', 4, repeat('x', 41))->>'code' = 'INVALID_INPUT',
  'room names longer than 40 characters are rejected');
reset role;

-- ---------------------------------------------------------------- admin acts on bookings
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.move_session_booking(
    (select id from public.appointments where session_id = (select id from s_ids where k = 'S1')
       and beneficiary_id = '00000000-0000-0000-0000-0000000000b2' and status <> 'cancelled'),
    (select id from public.clinic_sessions where doctor_id = '00000000-0000-0000-0000-0000000000d1' and session_date = current_date + 50))->>'success')::boolean,
  'admin moves a patient''s booking to another session');
select t.ok((public.cancel_appointment(
    (select id from public.appointments where session_id = (select id from s_ids where k = 'S1')
       and status <> 'cancelled' limit 1))->>'success')::boolean,
  'admin cancels a patient''s booking');
reset role;
select t.ok((select places_left from public.clinic_session_availability where session_id = (select id from s_ids where k = 'S1')) = 3,
  'S1 is empty again after the admin move and cancel');

-- ---------------------------------------------------------------- doctor patient summary access
reset role;
select set_config('request.jwt.claims', '', false);
update public.profiles set allergies = 'Penicillin' where id = '00000000-0000-0000-0000-0000000000a1';
-- D has (and had) bookings from P; D2 never has.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((select allergies from public.profiles where id = '00000000-0000-0000-0000-0000000000a1') = 'Penicillin',
  'doctor can read health details of a patient booked with them');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d2","email":"d2@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(not exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'),
  'another doctor cannot read that patient''s profile');
reset role;

-- ---------------------------------------------------------------- family members: edit and remove
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
update public.beneficiaries set display_name = 'Kiddo', hospital_file_id = 'F-1001'
where account_holder_id = auth.uid() and relationship = 'child';
select t.ok((select display_name from public.beneficiaries where account_holder_id = auth.uid() and relationship = 'child') = 'Kiddo',
  'patient can edit a family member');
select t.ok(public.remove_beneficiary('00000000-0000-0000-0000-0000000000b1')->>'code' = 'CANNOT_REMOVE_SELF',
  'patient cannot remove their own "self" record');
select t.ok(public.remove_beneficiary('00000000-0000-0000-0000-0000000000b2')->>'code' = 'NOT_FOUND',
  'patient cannot remove another account''s family member');
-- Give the child an upcoming booking: removal is refused until it's cancelled.
insert into s_ids
select 'KID', (public.book_session((select id from s_ids where k = 'S1'),
  (select id from public.beneficiaries where account_holder_id = auth.uid() and relationship = 'child'))->>'appointment_id')::uuid;
select t.ok(public.remove_beneficiary((select id from public.beneficiaries where account_holder_id = auth.uid() and relationship = 'child'))->>'code' = 'HAS_UPCOMING_VISITS',
  'family member with an upcoming booking cannot be removed');
select t.ok((public.cancel_appointment((select id from s_ids where k = 'KID'))->>'success')::boolean, 'cancel the child''s booking');
select t.ok((public.remove_beneficiary((select id from public.beneficiaries where account_holder_id = auth.uid() and relationship = 'child'))->>'success')::boolean,
  'family member is removed once nothing is booked');
select t.ok((select archived_at is not null from public.beneficiaries where account_holder_id = auth.uid() and relationship = 'child'),
  'removal archives the row (history keeps the name)');
select t.ok(public.book_session((select id from s_ids where k = 'S1'),
  (select id from public.beneficiaries where account_holder_id = auth.uid() and relationship = 'child'))->>'code' = 'BENEFICIARY_REMOVED',
  'a removed family member cannot be booked');
reset role;

-- ---------------------------------------------------------------- hospital time zone
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  begin
    update public.hospital_settings set time_zone = 'Mars/Olympus_Mons' where id = 1;
    raise exception 'FAIL: invalid time zone accepted';
  exception when invalid_parameter_value then raise notice 'PASS: unknown time zone is rejected'; end;
end $$;
update public.hospital_settings set time_zone = 'Africa/Lagos' where id = 1;
select t.ok((select time_zone from public.hospital_settings where id = 1) = 'Africa/Lagos', 'admin sets a valid time zone');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
do $$ declare n int; begin
  update public.hospital_settings set time_zone = 'UTC' where id = 1;
  get diagnostics n = row_count;
  perform t.ok(n = 0, 'patient cannot change the time zone');
end $$;
reset role;
update public.hospital_settings set time_zone = current_setting('TimeZone') where id = 1;

-- ---------------------------------------------------------------- failed notifications (admin)
reset role;
select set_config('request.jwt.claims', '', false);
update public.notification_deliveries
set status = 'failed', error = 'SMTP 550', attempts = 3
where id = (select id from public.notification_deliveries
            where recipient_id = '00000000-0000-0000-0000-0000000000a1' order by created_at limit 1);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((select count(*) from public.notification_deliveries where status = 'failed') = 1,
  'admin can see failed deliveries for any recipient');
select t.ok((public.retry_notification_delivery((select id from public.notification_deliveries where status = 'failed'))->>'success')::boolean,
  'admin retries a failed delivery');
select t.ok((select count(*) from public.notification_deliveries where status = 'failed') = 0
  and exists (select 1 from public.notification_deliveries where error is null and attempts = 0 and status = 'pending'
              and recipient_id = '00000000-0000-0000-0000-0000000000a1'),
  'retry resets the row to pending with a fresh attempt count');
select t.ok(public.retry_notification_delivery(gen_random_uuid())->>'code' = 'NOT_MODIFIABLE',
  'retrying a row that is not failed is refused');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"q@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(not exists (select 1 from public.notification_deliveries where recipient_id = '00000000-0000-0000-0000-0000000000a1'),
  'patients still only see their own deliveries');
select t.ok(public.retry_notification_delivery(gen_random_uuid())->>'code' = 'FORBIDDEN',
  'patients cannot retry deliveries');
reset role;

-- =================================================================== hospital info + settings
reset role;
select set_config('request.jwt.claims', '', false);
set role anon;
select t.ok((select name from public.hospital_info where id = 1) = 'FAME Hospital',
  'signed-out visitors can read hospital info');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"q@x.test","role":"authenticated"}', false);
set role authenticated;
do $$ declare n int; begin
  update public.hospital_info set phone = '+234 1 000 0000' where id = 1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: patient updated hospital info'; end if;
  raise notice 'PASS: patients cannot change hospital info';
end $$;
select t.ok(not exists (select 1 from public.check_in_secret), 'patients cannot read the check-in code');
select t.ok(public.rotate_check_in_code()->>'code' = 'FORBIDDEN', 'patients cannot rotate the check-in code');
do $$ declare n int; begin
  update public.hospital_settings set booking_window_days = 5 where id = 1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: patient changed settings'; end if;
  raise notice 'PASS: patients cannot change platform settings';
end $$;
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
update public.hospital_info
set phone = ' +234 (1) 555-0100 ', email = ' Desk@FAME.example ', address = '1 Hospital Road'
where id = 1;
select t.ok((select phone = '+234 (1) 555-0100' and email = 'desk@fame.example' from public.hospital_info),
  'admin updates hospital info (trimmed, email lower-cased)');
reset role;
select t.ok((select updated_by from public.hospital_info) = '00000000-0000-0000-0000-0000000000ad', 'hospital info records who changed it');
set role anon;
do $$ begin
  begin
    perform updated_by from public.hospital_info;
    raise exception 'FAIL: anon read hospital_info.updated_by';
  exception when insufficient_privilege then raise notice 'PASS: who edited hospital info is not public'; end;
end $$;
reset role;
set role authenticated;
do $$ begin
  begin
    update public.hospital_info set email = 'not-an-email' where id = 1;
    raise exception 'FAIL: invalid email accepted';
  exception when check_violation then raise notice 'PASS: invalid hospital email is rejected'; end;
  begin
    update public.hospital_info set website = 'http://insecure.example' where id = 1;
    raise exception 'FAIL: http website accepted';
  exception when check_violation then raise notice 'PASS: hospital website must be https'; end;
  begin
    update public.hospital_settings set booking_window_days = 0 where id = 1;
    raise exception 'FAIL: zero booking window accepted';
  exception when check_violation then raise notice 'PASS: booking window must be at least a day'; end;
end $$;
select t.ok(exists (select 1 from public.admin_audit_log where action = 'hospital_info_updated'
                    and metadata->'fields' ? 'phone'),
  'hospital info changes are audited with the changed fields');
select t.ok((select code from public.check_in_secret) ~ '^[A-Z2-9]{6}$', 'admin reads the 6-character check-in code');
create temp table old_code as select code from public.check_in_secret;
grant select on old_code to public;
select t.ok((public.rotate_check_in_code()->>'success')::boolean, 'admin rotates the check-in code');
select t.ok((select code from public.check_in_secret) <> (select code from old_code), 'rotating issues a new code');
select t.ok(exists (select 1 from public.admin_audit_log where action = 'check_in_code_rotated'),
  'rotating the check-in code is audited');
reset role;

-- =================================================================== queue: setup
-- P2/P3 patients, D3 doctor (made directly by the owner).
reset role;
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'p2@x.test', '{"full_name":"Pia"}'),
  ('00000000-0000-0000-0000-0000000000c2', 'p3@x.test', '{"full_name":"Remi"}'),
  ('00000000-0000-0000-0000-0000000000d3', 'd3@x.test', '{"full_name":"Doc Three"}');
update public.profiles set role = 'doctor' where id = '00000000-0000-0000-0000-0000000000d3';
insert into public.doctors (id, specialty) values ('00000000-0000-0000-0000-0000000000d3', 'GP');
insert into public.beneficiaries (id, account_holder_id, display_name, relationship, dob, gender) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000c1', 'Pia', 'self', '1990-01-01', 'female'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000c2', 'Remi', 'self', '1990-01-01', 'male');
update public.hospital_settings set time_zone = current_setting('TimeZone'), check_in_opens_minutes = 120 where id = 1;
insert into public.clinic_sessions (id, doctor_id, session_date, start_time, end_time, capacity) values
  -- today, all day (check-in open)
  ('00000000-0000-0000-0000-0000000006a1', '00000000-0000-0000-0000-0000000000d3', current_date, '00:00', '23:59:59', 10),
  -- in two days (check-in not open yet)
  ('00000000-0000-0000-0000-0000000006a2', '00000000-0000-0000-0000-0000000000d3', current_date + 2, '09:00', '12:00', 10),
  -- in 20 days, one place (waitlist)
  ('00000000-0000-0000-0000-0000000006a3', '00000000-0000-0000-0000-0000000000d3', current_date + 20, '09:00', '12:00', 1),
  -- 200 days ahead (outside a 60-day booking window)
  ('00000000-0000-0000-0000-0000000006a4', '00000000-0000-0000-0000-0000000000d3', current_date + 200, '09:00', '12:00', 5),
  -- yesterday (over: automatic no-show)
  ('00000000-0000-0000-0000-0000000006a5', '00000000-0000-0000-0000-0000000000d3', current_date - 1, '09:00', '10:00', 5);
-- Yesterday's booking that never checked in.
insert into public.appointments (id, patient_id, account_holder_id, beneficiary_id, doctor_id, session_id, appointment_date, start_time, status, appointment_type)
values ('00000000-0000-0000-0000-0000000007a5', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1',
        '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d3',
        '00000000-0000-0000-0000-0000000006a5', current_date - 1, '09:00', 'confirmed', 'in-clinic');
create temp table ids (k text primary key, v uuid);
grant all on ids to public;
update public.hospital_settings set booking_window_days = 60 where id = 1;

-- =================================================================== booking window
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","email":"p2@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.book_session('00000000-0000-0000-0000-0000000006a4', '00000000-0000-0000-0000-0000000000e1')->>'code' = 'OUTSIDE_BOOKING_WINDOW',
  'booking beyond the booking window is refused');
select t.ok(not (select is_bookable from public.clinic_session_availability where session_id = '00000000-0000-0000-0000-0000000006a4'),
  'sessions beyond the booking window are not bookable');

-- =================================================================== check-in
insert into ids values ('p2_today', (public.book_session('00000000-0000-0000-0000-0000000006a1', '00000000-0000-0000-0000-0000000000e1')->>'appointment_id')::uuid);
insert into ids values ('p2_later', (public.book_session('00000000-0000-0000-0000-0000000006a2', '00000000-0000-0000-0000-0000000000e1')->>'appointment_id')::uuid);
select t.ok((select source from public.appointments where id = (select v from ids where k = 'p2_today')) = 'patient',
  'patient bookings are marked source=patient');
select t.ok(public.check_in_visit((select v from ids where k = 'p2_today'), 'WRONG1')->>'code' = 'WRONG_CODE',
  'check-in with the wrong code fails');
reset role;
create temp table code as select code from public.check_in_secret;
grant select on code to public;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","email":"p2@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.check_in_visit((select v from ids where k = 'p2_later'), (select code from code))->>'code' = 'CHECK_IN_NOT_OPEN',
  'check-in before the window opens is refused');
select t.ok((public.check_in_visit((select v from ids where k = 'p2_today'), lower((select code from code)))->>'queue_number')::int = 1,
  'patient checks in with the code (case-insensitive) and gets queue number 1');
select t.ok((public.check_in_visit((select v from ids where k = 'p2_today'), 'anything')->>'already')::boolean,
  'checking in twice is harmless');
select t.ok(public.move_session_booking((select v from ids where k = 'p2_today'), '00000000-0000-0000-0000-0000000006a2')->>'code' = 'NOT_MODIFIABLE',
  'a checked-in booking cannot be moved');
select t.ok(public.advance_visit((select v from ids where k = 'p2_today'), 'call')->>'code' = 'FORBIDDEN',
  'patients cannot call themselves in');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","email":"p3@x.test","role":"authenticated"}', false);
set role authenticated;
insert into ids values ('p3_today', (public.book_session('00000000-0000-0000-0000-0000000006a1', '00000000-0000-0000-0000-0000000000e2')->>'appointment_id')::uuid);
select t.ok(public.check_in_visit((select v from ids where k = 'p2_today'), (select code from code))->>'code' = 'FORBIDDEN',
  'a patient cannot check in someone else''s booking');
select t.ok(public.get_queue_status((select v from ids where k = 'p2_today'))->>'code' = 'FORBIDDEN',
  'a patient cannot see someone else''s queue status');
reset role;

-- Doctor marks P3 arrived (no code needed).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d3","email":"d3@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.advance_visit((select v from ids where k = 'p3_today'), 'arrive')->>'queue_number')::int = 2,
  'doctor marks a patient arrived without the code (queue number 2)');
select t.ok((select waiting = 2 and booked = 2 and not_arrived = 0 from public.clinic_session_progress
             where session_id = '00000000-0000-0000-0000-0000000006a1'),
  'session progress counts two waiting');
do $$ begin
  begin
    update public.appointments set queue_number = 99 where id = (select v from ids where k = 'p3_today');
    raise exception 'FAIL: doctor edited queue number directly';
  exception when insufficient_privilege then raise notice 'PASS: doctors cannot edit queue fields directly'; end;
end $$;
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","email":"p3@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.get_queue_status((select v from ids where k = 'p3_today'))->>'position')::int = 2,
  'P3 is second in line');
select t.ok(not exists (select 1 from public.clinic_session_progress), 'patients cannot read session progress');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.call_next_in_queue('00000000-0000-0000-0000-0000000006a1')->>'code' = 'FORBIDDEN',
  'another doctor cannot call patients from this session');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d3","email":"d3@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.call_next_in_queue('00000000-0000-0000-0000-0000000006a1')->>'appointment_id' = (select v from ids where k = 'p2_today')::text,
  'call next calls the first to arrive');
reset role;
select t.ok((select array_agg(channel order by channel) from public.notification_deliveries
             where appointment_id = (select v from ids where k = 'p2_today') and event_type = 'queue_called') = array['push', 'sms'],
  'the called patient gets a push and an SMS');
select t.ok((select array_agg(channel) from public.notification_deliveries
             where appointment_id = (select v from ids where k = 'p3_today') and event_type = 'queue_next') = array['push'],
  'the next patient gets a "you''re next" push');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","email":"p3@x.test","role":"authenticated"}', false);
set role authenticated;
create temp table qs as select public.get_queue_status((select v from ids where k = 'p3_today')) as q;
select t.ok((select (q->>'position')::int = 1 and (q->>'now_serving')::int = 1 from qs),
  'P3 is now first in line and number 1 is being seen');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d3","email":"d3@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.advance_visit((select v from ids where k = 'p2_today'), 'no_show')->>'code' = 'NOT_MODIFIABLE',
  'a patient who was called cannot be marked a no-show');
select t.ok((public.advance_visit((select v from ids where k = 'p2_today'), 'complete')->>'success')::boolean,
  'doctor marks the visit done');
select t.ok((select status = 'completed' and finished_at is not null from public.appointments where id = (select v from ids where k = 'p2_today')),
  'finished visits are completed with a finish time');
select t.ok(public.call_next_in_queue('00000000-0000-0000-0000-0000000006a1')->>'appointment_id' = (select v from ids where k = 'p3_today')::text,
  'call next moves on to the second patient');
select t.ok((public.advance_visit((select v from ids where k = 'p3_today'), 'requeue')->>'success')::boolean,
  'a mistaken call can be undone');
select t.ok((select called_at is null from public.appointments where id = (select v from ids where k = 'p3_today')),
  'undoing a call puts the patient back in line');
select t.ok(public.advance_visit((select v from ids where k = 'p2_later'), 'no_show')->>'code' = 'TOO_EARLY',
  'a future visit cannot be marked a no-show');
select t.ok(public.call_next_in_queue('00000000-0000-0000-0000-0000000006a2')->>'code' = 'QUEUE_EMPTY',
  'call next on an empty queue says so');

do $$ begin
  begin
    update public.appointments set finished_at = now() - interval '5 hours' where id = (select v from ids where k = 'p2_today');
    raise exception 'FAIL: doctor edited finished_at directly';
  exception when insufficient_privilege then raise notice 'PASS: doctors cannot rewrite visit timings directly'; end;
  begin
    update public.appointments set status = 'completed' where id = (select v from ids where k = 'p2_later');
    raise exception 'FAIL: doctor completed a future visit directly';
  exception when insufficient_privilege then raise notice 'PASS: doctors cannot mark a future visit seen directly'; end;
end $$;

-- =================================================================== follow-ups
select t.ok((public.book_follow_up((select v from ids where k = 'p2_today'), '00000000-0000-0000-0000-0000000006a4', 'Review results')->>'success')::boolean,
  'doctor books a follow-up (even beyond the patient booking window)');
reset role;
select t.ok((select source = 'follow_up' and booked_by = '00000000-0000-0000-0000-0000000000d3' and follow_up_of = (select v from ids where k = 'p2_today')
                    and account_holder_id = '00000000-0000-0000-0000-0000000000c1' and reason = 'Review results'
             from public.appointments where session_id = '00000000-0000-0000-0000-0000000006a4'),
  'follow-up is linked to the original visit and patient');
select t.ok(exists (select 1 from public.notification_deliveries d join public.appointments a on a.id = d.appointment_id
                    where a.session_id = '00000000-0000-0000-0000-0000000006a4' and d.event_type = 'follow_up_booked'),
  'the patient is told about the follow-up');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.book_follow_up((select v from ids where k = 'p2_today'), '00000000-0000-0000-0000-0000000006a2')->>'code' = 'FORBIDDEN',
  'another doctor cannot book follow-ups for this visit');
reset role;

-- =================================================================== waitlist
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","email":"p2@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.join_waitlist('00000000-0000-0000-0000-0000000006a3', '00000000-0000-0000-0000-0000000000e1')->>'code' = 'SESSION_HAS_PLACES',
  'no waitlist while a session has places');
insert into ids values ('p2_full', (public.book_session('00000000-0000-0000-0000-0000000006a3', '00000000-0000-0000-0000-0000000000e1')->>'appointment_id')::uuid);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","email":"p3@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.join_waitlist('00000000-0000-0000-0000-0000000006a3', '00000000-0000-0000-0000-0000000000e2', 'cough')->>'position')::int = 1,
  'patient joins the waitlist of a full session (first in line)');
select t.ok(public.join_waitlist('00000000-0000-0000-0000-0000000006a3', '00000000-0000-0000-0000-0000000000e2')->>'code' = 'ALREADY_WAITING',
  'cannot join the same waitlist twice');
select t.ok((select position = 1 from public.my_waitlist_entries where session_id = '00000000-0000-0000-0000-0000000006a3'),
  'patient sees their waitlist place');
select t.ok((select waitlist_count = 1 from public.clinic_session_availability where session_id = '00000000-0000-0000-0000-0000000006a3'),
  'availability shows how many are waiting');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","email":"p2@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(not exists (select 1 from public.session_waitlist), 'patients cannot see other people''s waitlist entries');
select t.ok((public.cancel_appointment((select v from ids where k = 'p2_full'))->>'success')::boolean, 'P2 cancels the only place');
reset role;
select t.ok((select status = 'booked' and appointment_id is not null from public.session_waitlist
             where session_id = '00000000-0000-0000-0000-0000000006a3' and beneficiary_id = '00000000-0000-0000-0000-0000000000e2'),
  'the freed place goes to the first person waiting');
select t.ok((select source = 'waitlist' and status = 'confirmed' and reason = 'cough' from public.appointments
             where session_id = '00000000-0000-0000-0000-0000000006a3' and beneficiary_id = '00000000-0000-0000-0000-0000000000e2'),
  'the waitlist booking is confirmed with their reason');
select t.ok(exists (select 1 from public.notification_deliveries d join public.appointments a on a.id = d.appointment_id
                    where a.session_id = '00000000-0000-0000-0000-0000000006a3' and d.event_type = 'waitlist_booked'),
  'they are told they got the place');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","email":"p2@x.test","role":"authenticated"}', false);
set role authenticated;
insert into ids values ('p2_wait', (public.join_waitlist('00000000-0000-0000-0000-0000000006a3', '00000000-0000-0000-0000-0000000000e1')->>'entry_id')::uuid);
select t.ok((public.leave_waitlist((select v from ids where k = 'p2_wait'))->>'success')::boolean, 'patient leaves a waitlist');
select t.ok(public.leave_waitlist((select v from ids where k = 'p2_wait'))->>'code' = 'NOT_MODIFIABLE', 'leaving twice is refused');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","email":"p3@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.leave_waitlist((select v from ids where k = 'p2_wait'))->>'code' = 'NOT_FOUND', 'cannot leave someone else''s waitlist entry');
reset role;

-- =================================================================== housekeeping
reset role;
select set_config('request.jwt.claims', '', false);
update public.hospital_settings set auto_no_show = true, no_show_after_minutes = 0 where id = 1;
-- Yesterday: one patient called in but never marked done, one checked in and never called.
insert into public.appointments (id, patient_id, account_holder_id, beneficiary_id, doctor_id, session_id, appointment_date, start_time, status, appointment_type, checked_in_at, queue_number, called_at)
values
  ('00000000-0000-0000-0000-0000000007b1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c2',
   '00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d3',
   '00000000-0000-0000-0000-0000000006a5', current_date - 1, '09:00', 'confirmed', 'in-clinic', now() - interval '1 day', 1, now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000007b2', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a2',
   '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000d3',
   '00000000-0000-0000-0000-0000000006a5', current_date - 1, '09:00', 'confirmed', 'in-clinic', now() - interval '1 day', 2, null);
select t.ok((public.run_visit_housekeeping()->>'no_shows')::int >= 1, 'housekeeping runs');
select t.ok((select status = 'no_show' from public.appointments where id = '00000000-0000-0000-0000-0000000007a5'),
  'a booked patient who never arrived becomes a no-show after the session');
select t.ok(exists (select 1 from public.notification_deliveries
                    where appointment_id = '00000000-0000-0000-0000-0000000007a5' and event_type = 'visit_missed'),
  'the patient is told they missed the visit');
select t.ok((select status from public.appointments where id = (select v from ids where k = 'p3_today')) = 'confirmed',
  'visits in a session that is still running are left open');
select t.ok((select status from public.appointments where id = '00000000-0000-0000-0000-0000000007b1') = 'completed',
  'a patient called in but never marked done is marked seen after the session');
select t.ok((select status from public.appointments where id = '00000000-0000-0000-0000-0000000007b2') = 'no_show',
  'a patient who checked in but was never called is a no-show after the session');
select t.ok(public.run_visit_housekeeping() ? 'reminders_evening', 'housekeeping reports reminder counts');
update public.hospital_settings set reminders_enabled = false where id = 1;
select t.ok((public.run_visit_housekeeping()->>'reminders_morning')::int = 0
  and (public.run_visit_housekeeping()->>'reminders_evening')::int = 0,
  'no reminders when they are switched off');
update public.hospital_settings set reminders_enabled = true where id = 1;
select t.ok(not has_function_privilege('authenticated', 'public.run_visit_housekeeping()', 'execute'),
  'clients cannot run housekeeping');

-- =================================================================== reports
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
create temp table rep as select public.visit_report(current_date - 7, current_date + 7) as j;
grant select on rep to public;
select t.ok(((select j from rep)->>'success')::boolean, 'admin runs the visit report');
select t.ok(((select j from rep)->'totals'->>'seen')::int >= 1 and ((select j from rep)->'totals'->>'no_show')::int >= 1,
  'report counts seen visits and no-shows');
select t.ok(jsonb_array_length((select j from rep)->'doctors') >= 1 and jsonb_array_length((select j from rep)->'days') >= 1,
  'report breaks down by doctor and by day');
select t.ok(public.visit_report(current_date, current_date - 1)->>'code' = 'INVALID_INPUT', 'report rejects a backwards range');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d3","email":"d3@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.visit_report(current_date - 7, current_date)->>'code' = 'FORBIDDEN', 'doctors cannot run the admin report');
reset role;

-- =================================================================== rewritten policies (query performance)
-- Same visibility as before the policies were rewritten to evaluate the
-- caller once per query.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(exists (select 1 from public.beneficiaries where id = '00000000-0000-0000-0000-0000000000b1'),
  'doctor reads the family record of a patient booked with them');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d2","email":"d2@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(not exists (select 1 from public.beneficiaries where id = '00000000-0000-0000-0000-0000000000b1'),
  'another doctor cannot read that family record');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-0000000000a1')
    and exists (select 1 from public.beneficiaries where id = '00000000-0000-0000-0000-0000000000b1')
    and exists (select 1 from public.appointments where account_holder_id = '00000000-0000-0000-0000-0000000000a1'),
  'admin still reads every profile, family record and visit');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"q@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(not exists (select 1 from public.appointments where account_holder_id = '00000000-0000-0000-0000-0000000000a1')
    and not exists (select 1 from public.beneficiaries where id = '00000000-0000-0000-0000-0000000000b1'),
  'a patient cannot read another account''s visits or family records');
reset role;
select set_config('request.jwt.claims', '', false);
set role anon;
select t.ok(
  (select count(*) from public.profiles) = 0
  and (select count(*) from public.appointments) = 0
  and (select count(*) from public.beneficiaries) = 0
  and (select count(*) from public.doctors) = 0
  and (select count(*) from public.notification_deliveries) = 0,
  'signed-out visitors read no profiles, visits, family records, doctors or deliveries');
reset role;

-- =================================================================== doctor directory
-- Patients see doctors' names (not the rest of their profiles) and nobody else's.
select set_config('t.doc_name', (select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000000d1'), false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((select full_name from public.doctor_directory where id = '00000000-0000-0000-0000-0000000000d1') = current_setting('t.doc_name'),
  'patient reads a doctor''s name from doctor_directory');
select t.ok(not exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-0000000000d1'),
  'patient still cannot read the doctor''s profile row');
select t.ok(not exists (select 1 from public.doctor_directory where id in ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000ad')),
  'doctor_directory lists doctors only, not patients or admins');
select t.ok((select array_agg(column_name::text order by ordinal_position) from information_schema.columns
             where table_schema = 'public' and table_name = 'doctor_directory') = array['id', 'full_name', 'is_active'],
  'doctor_directory exposes only id, name and account state');
reset role;
update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000a1';
set role authenticated;
select t.ok((select count(*) from public.doctor_directory) = 0, 'a deactivated account reads no doctor names');
reset role;
update public.profiles set is_active = true where id = '00000000-0000-0000-0000-0000000000a1';
select set_config('request.jwt.claims', '', false);
set role anon;
do $$ begin
  begin
    perform 1 from public.doctor_directory;
    raise exception 'FAIL: anon read doctor_directory';
  exception when insufficient_privilege then raise notice 'PASS: signed-out visitors cannot read doctor_directory'; end;
end $$;
reset role;

-- =================================================================== user management
-- U1 future admin (signed in before), U2 future doctor, U3 invite not accepted yet, U4 doctor via code.
reset role;
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at, last_sign_in_at) values
  ('00000000-0000-0000-0000-0000000001a1', 'u1@x.test', '{"full_name":"Una Admin"}', now(), now()),
  ('00000000-0000-0000-0000-0000000001a2', 'u2@x.test', '{"full_name":"Uche Doc"}', now(), null),
  ('00000000-0000-0000-0000-0000000001a3', 'u3@x.test', '{"full_name":"Pending 50%_Person"}', null, null),
  ('00000000-0000-0000-0000-0000000001a4', 'u4@x.test', '{"full_name":"Ulla Doc"}', now(), null);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  begin
    perform * from public.admin_list_users();
    raise exception 'FAIL: patient listed users';
  exception when insufficient_privilege then raise notice 'PASS: patients cannot list users'; end;
  begin
    perform * from public.admin_get_user('00000000-0000-0000-0000-0000000000ad');
    raise exception 'FAIL: patient read a user via admin_get_user';
  exception when insufficient_privilege then raise notice 'PASS: patients cannot read users via admin_get_user'; end;
  begin
    perform * from public.admin_find_auth_user('a@x.test');
    raise exception 'FAIL: authenticated called admin_find_auth_user';
  exception when insufficient_privilege then raise notice 'PASS: admin_find_auth_user is service-role only'; end;
end $$;
select t.ok(public.admin_set_user_role('00000000-0000-0000-0000-0000000000a1', 'admin')->>'code' = 'FORBIDDEN',
  'patients cannot change roles (not even their own)');
select t.ok((select role from public.profiles where id = auth.uid()) = 'patient', 'patient is still a patient');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  begin
    perform * from public.admin_list_users();
    raise exception 'FAIL: doctor listed users';
  exception when insufficient_privilege then raise notice 'PASS: doctors cannot list users'; end;
end $$;
select t.ok(public.admin_set_user_role('00000000-0000-0000-0000-0000000001a3', 'doctor', 'GP')->>'code' = 'FORBIDDEN',
  'doctors cannot change roles');
reset role;

select set_config('request.jwt.claims', '', false);
set role anon;
do $$ begin
  begin
    perform * from public.admin_list_users();
    raise exception 'FAIL: anon listed users';
  exception when insufficient_privilege then raise notice 'PASS: anon cannot list users'; end;
  begin
    perform public.admin_set_user_role(gen_random_uuid(), 'admin');
    raise exception 'FAIL: anon called admin_set_user_role';
  exception when insufficient_privilege then raise notice 'PASS: anon cannot change roles'; end;
  begin
    perform public.claim_user_invite('ANYTHING');
    raise exception 'FAIL: anon called claim_user_invite';
  exception when insufficient_privilege then raise notice 'PASS: anon cannot claim invites'; end;
end $$;
reset role;

-- Admin lists and searches.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((select email = 'u3@x.test' and not email_confirmed and role = 'patient' from public.admin_list_users('U3@X'))
  and (select count(*) from public.admin_list_users('u3@x')) = 1,
  'admin finds a user by email (case-insensitive) and sees the invite is not accepted');
select t.ok((select email_confirmed and last_sign_in_at is not null from public.admin_list_users('Una')),
  'admin sees confirmed accounts and their last sign-in');
select t.ok((select count(*) from public.admin_list_users('_')) = 1 and (select count(*) from public.admin_list_users('50%')) = 1,
  'search treats % and _ literally');
select t.ok((select count(*) from public.admin_list_users('+15551234567')) = 1, 'admin finds a user by phone');
select t.ok((select count(*) from public.admin_list_users(null, 'admin')) = 1
  and (select bool_and(role = 'doctor') from public.admin_list_users(null, 'doctor')),
  'role filter');
select t.ok((select count(*) from public.admin_list_users(null, null, true, 2, 0)) = 2
  and not exists (select id from public.admin_list_users(null, null, true, 2, 0)
                  intersect select id from public.admin_list_users(null, null, true, 2, 2)),
  'limit/offset paging');
select t.ok((select email from public.admin_get_user('00000000-0000-0000-0000-0000000001a2')) = 'u2@x.test',
  'admin reads one user');
do $$ begin
  begin
    perform * from public.admin_list_users(null, 'superuser');
    raise exception 'FAIL: unknown role filter accepted';
  exception when invalid_parameter_value then raise notice 'PASS: unknown role filter is rejected'; end;
end $$;

-- Role changes.
select t.ok(public.admin_set_user_role('00000000-0000-0000-0000-0000000000ad', 'patient')->>'code' = 'CANNOT_CHANGE_OWN_ROLE',
  'admin cannot change own role');
select t.ok(public.admin_set_user_role('00000000-0000-0000-0000-0000000001a1', 'owner')->>'code' = 'INVALID_INPUT',
  'unknown role is rejected');
select t.ok((public.admin_set_user_role('00000000-0000-0000-0000-0000000001a1', 'admin')->>'success')::boolean,
  'admin promotes a patient to admin');
select t.ok((select role from public.profiles where id = '00000000-0000-0000-0000-0000000001a1') = 'admin',
  'the promoted user is an admin');
select t.ok(exists (select 1 from public.admin_audit_log where action = 'user_role_changed'
                    and target_id = '00000000-0000-0000-0000-0000000001a1'
                    and metadata->>'from' = 'patient' and metadata->>'to' = 'admin'
                    and actor_id = '00000000-0000-0000-0000-0000000000ad'),
  'role change is audited with from/to');
select t.ok(public.admin_set_user_role('00000000-0000-0000-0000-0000000001a2', 'doctor')->>'code' = 'SPECIALTY_REQUIRED',
  'a new doctor needs a specialty');
select t.ok((public.admin_set_user_role('00000000-0000-0000-0000-0000000001a2', 'doctor', ' Dermatology ', 'Skin Clinic')->>'success')::boolean,
  'admin promotes a patient to doctor');
select t.ok((select specialty = 'Dermatology' and department = 'Skin Clinic' and is_active from public.doctors where id = '00000000-0000-0000-0000-0000000001a2'),
  'promotion creates the doctor row (trimmed specialty, department)');
select t.ok((public.admin_set_user_role('00000000-0000-0000-0000-0000000001a2', 'patient')->>'success')::boolean,
  'admin demotes a doctor to patient');
select t.ok((select not is_active and not is_accepting_bookings from public.doctors where id = '00000000-0000-0000-0000-0000000001a2'),
  'demoting a doctor keeps the doctor row but deactivates it');
select t.ok((public.admin_set_user_role('00000000-0000-0000-0000-0000000001a2', 'doctor')->>'success')::boolean,
  'a former doctor can be promoted again without a specialty');
select t.ok((select is_active and is_accepting_bookings and specialty = 'Dermatology' from public.doctors where id = '00000000-0000-0000-0000-0000000001a2'),
  're-promotion reactivates the existing doctor row');
select t.ok((public.admin_set_user_role('00000000-0000-0000-0000-0000000001a1', 'patient')->>'success')::boolean,
  'admin demotes another admin while one admin remains');
reset role;

-- The last active admin can't be demoted or deactivated, even by the owner.
select set_config('request.jwt.claims', '', false);
do $$ begin
  begin
    update public.profiles set role = 'patient' where id = '00000000-0000-0000-0000-0000000000ad';
    raise exception 'FAIL: last admin demoted';
  exception when insufficient_privilege then raise notice 'PASS: last admin cannot be demoted'; end;
  begin
    update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000ad';
    raise exception 'FAIL: last admin deactivated';
  exception when insufficient_privilege then raise notice 'PASS: last admin cannot be deactivated'; end;
end $$;

-- Invite codes for admins and doctors.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
insert into public.doctor_invites (code, email, role, created_by)
values ('ADMINV01', 'U3@x.test', 'admin', auth.uid());
insert into public.doctor_invites (code, email, specialty, department, created_by)
values ('DOCINV03', 'u4@x.test', 'Oncology', null, auth.uid());
insert into public.doctor_invites (code, email, role, created_by)
values ('ADMINV02', 'nobody@x.test', 'admin', auth.uid());
do $$ begin
  begin
    insert into public.doctor_invites (code, email, created_by) values ('DOCNOSP1', 'n@x.test', auth.uid());
    raise exception 'FAIL: doctor invite without specialty accepted';
  exception when check_violation then raise notice 'PASS: doctor invites still need a specialty'; end;
  begin
    insert into public.doctor_invites (code, email, role, created_by) values ('BADROLE1', 'n@x.test', 'patient', auth.uid());
    raise exception 'FAIL: patient invite code accepted';
  exception when check_violation then raise notice 'PASS: invite codes are for doctors and admins only'; end;
end $$;
select t.ok(exists (select 1 from public.admin_audit_log where action = 'user_invited'
                    and metadata->>'role' = 'admin' and metadata->>'method' = 'code' and metadata->>'email' = 'U3@x.test'),
  'admin invite codes are audited as user_invited (method code)');
update public.doctor_invites set status = 'revoked' where code = 'ADMINV02';
select t.ok(exists (select 1 from public.admin_audit_log where action = 'user_invite_revoked' and metadata->>'role' = 'admin'),
  'revoking an invite is audited');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"q@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.claim_user_invite('ADMINV01')->>'success')::boolean = false,
  'claim_user_invite: an invite for another email fails');
select t.ok((select role from public.profiles where id = auth.uid()) = 'patient', 'and grants nothing');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000001a3","email":"u3@X.TEST","role":"authenticated"}', false);
set role authenticated;
create temp table claim_res as select public.claim_user_invite(' adminv01 ') as j;
grant select on claim_res to public;
select t.ok(((select j from claim_res)->>'success')::boolean and (select j from claim_res)->>'role' = 'admin',
  'claim_user_invite grants the admin role (email and code case-insensitive)');
select t.ok((select role from public.profiles where id = auth.uid()) = 'admin'
  and not exists (select 1 from public.doctors where id = auth.uid()),
  'admin invite sets the role without creating a doctor row');
select t.ok((public.claim_user_invite('ADMINV01')->>'success')::boolean = false, 'an admin invite cannot be claimed twice');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000001a4","email":"u4@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.claim_user_invite('DOCINV03')->>'role' = 'doctor', 'claim_user_invite grants the doctor role');
reset role;
select t.ok((select specialty = 'Oncology' and department = 'Outpatients' and is_active from public.doctors
             where id = '00000000-0000-0000-0000-0000000001a4')
  and (select status from public.doctor_invites where code = 'DOCINV03') = 'accepted',
  'doctor invite creates the doctor row and is marked accepted');

-- =================================================================== admin console
-- Hospital clock pinned to about midday (an Etc/GMT zone chosen from the UTC
-- hour), so check-in and reminder windows are deterministic. Dates below are
-- hospital dates (t.today). D3 = doctor, P2 (e1) / P3 (e2) / Q (b2) patients.
reset role;
select set_config('request.jwt.claims', '', false);
do $$
declare
  v_offset int := 12 - extract(hour from now() at time zone 'UTC')::int;
begin
  update public.hospital_settings
  set time_zone = case
        when v_offset > 0 then 'Etc/GMT-' || v_offset
        when v_offset < 0 then 'Etc/GMT+' || -v_offset
        else 'Etc/GMT'
      end,
      check_in_opens_minutes = 120,
      check_in_closes_minutes = 240
  where id = 1;
end $$;
select set_config('t.today', public.hospital_now()::date::text, false);
select t.ok(extract(hour from public.hospital_now()) between 12 and 13, 'hospital clock pinned to midday for these tests');

create temp table ac (k text primary key, v uuid);
grant all on ac to public;
-- X: today 09:00–15:00 (check-in open by the clock); Y: today 16:00–17:00
-- (not started); Z: tomorrow; W: yesterday (over).
insert into public.clinic_sessions (id, doctor_id, session_date, start_time, end_time, capacity) values
  ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000000d3', current_setting('t.today')::date, '09:00', '15:00', 10),
  ('00000000-0000-0000-0000-0000000008a2', '00000000-0000-0000-0000-0000000000d3', current_setting('t.today')::date, '16:00', '17:00', 10),
  ('00000000-0000-0000-0000-0000000008a3', '00000000-0000-0000-0000-0000000000d3', current_setting('t.today')::date + 1, '09:00', '10:00', 10),
  ('00000000-0000-0000-0000-0000000008a4', '00000000-0000-0000-0000-0000000000d3', current_setting('t.today')::date - 1, '09:00', '10:00', 10);

-- ---------------------------------------------------------------- admin RPCs are admin-only
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"p@x.test","role":"authenticated"}', false);
set role authenticated;
do $$
declare
  f text;
begin
  foreach f in array array[
    'select * from public.admin_appointments(''today'')',
    'select * from public.admin_appointment_counts(''today'')',
    'select * from public.admin_patient_directory()',
    'select * from public.admin_roster_staff()',
    'select * from public.admin_session_cancellations()',
    'select * from public.admin_activity()',
    'select * from public.staff_session_queue(''00000000-0000-0000-0000-0000000008a1'')'
  ]
  loop
    begin
      execute f;
      raise exception 'FAIL: patient ran %', f;
    exception when insufficient_privilege then null;
    end;
  end loop;
  raise notice 'PASS: patients cannot call the admin console RPCs';
end $$;
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d3","email":"d3@x.test","role":"authenticated"}', false);
set role authenticated;
do $$
declare
  f text;
begin
  foreach f in array array[
    'select * from public.admin_appointments(''today'')',
    'select * from public.admin_appointment_counts(''today'')',
    'select * from public.admin_patient_directory()',
    'select * from public.admin_roster_staff()',
    'select * from public.admin_session_cancellations()',
    'select * from public.admin_activity()'
  ]
  loop
    begin
      execute f;
      raise exception 'FAIL: doctor ran %', f;
    exception when insufficient_privilege then null;
    end;
  end loop;
  raise notice 'PASS: doctors cannot call the admin console RPCs';
end $$;
reset role;
select set_config('request.jwt.claims', '', false);
set role anon;
do $$ begin
  begin
    perform * from public.admin_appointments('today');
    raise exception 'FAIL: anon listed appointments';
  exception when insufficient_privilege then raise notice 'PASS: anon cannot call admin_appointments'; end;
end $$;
reset role;
select t.ok(not has_function_privilege('authenticated', 'public.admin_appointment_rows(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.log_activity(text, text, text, uuid, jsonb, uuid)', 'execute'),
  'internal helpers (appointment rows, log_activity) are not callable by clients');

-- ---------------------------------------------------------------- session series
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
create temp table series_res as
select public.create_clinic_sessions('00000000-0000-0000-0000-0000000000d3', current_setting('t.today')::date + 40, 2,
  array[extract(dow from current_setting('t.today')::date + 40)::int], '16:00', '17:00', 5) as j;
grant select on series_res to public;
select t.ok(((select j from series_res)->>'created')::int = 2 and (select j from series_res)->>'series_id' is not null,
  'weekly creation returns its series id');
select t.ok((select count(*) = 2
                and count(distinct series_id) = 1
                and bool_and(series_id = ((select j from series_res)->>'series_id')::uuid)
                and bool_and(series_weekdays = array[extract(dow from current_setting('t.today')::date + 40)::smallint])
                and bool_and(series_weeks = 2)
             from public.clinic_sessions
             where doctor_id = '00000000-0000-0000-0000-0000000000d3' and start_time = '16:00'
               and session_date in (current_setting('t.today')::date + 40, current_setting('t.today')::date + 47)),
  'weekly sessions share a series id, weekdays and week count');
select t.ok((public.create_clinic_sessions('00000000-0000-0000-0000-0000000000d3', current_setting('t.today')::date + 50, 1,
  array[extract(dow from current_setting('t.today')::date + 50)::int, extract(dow from current_setting('t.today')::date + 51)::int,
        extract(dow from current_setting('t.today')::date + 50)::int], '16:00', '17:00', 5)->>'created')::int = 2,
  'two weekdays in one week create two sessions');
select t.ok((select count(distinct series_id) = 1 and bool_and(cardinality(series_weekdays) = 2) and bool_and(series_weeks = 1)
             from public.clinic_sessions
             where doctor_id = '00000000-0000-0000-0000-0000000000d3' and start_time = '16:00'
               and session_date in (current_setting('t.today')::date + 50, current_setting('t.today')::date + 51)),
  'several weekdays form a series (weekdays de-duplicated)');
select t.ok((public.create_clinic_sessions('00000000-0000-0000-0000-0000000000d3', current_setting('t.today')::date + 55, 1,
  array[extract(dow from current_setting('t.today')::date + 55)::int], '16:00', '17:00', 5)->>'series_id') is null,
  'one-off creation has no series id');
select t.ok((select series_id is null and series_weekdays is null and series_weeks is null
             from public.clinic_session_availability
             where doctor_id = '00000000-0000-0000-0000-0000000000d3' and session_date = current_setting('t.today')::date + 55),
  'one-off session: series fields are null in availability');
select t.ok((select series_weeks = 2 from public.clinic_session_availability
             where doctor_id = '00000000-0000-0000-0000-0000000000d3' and session_date = current_setting('t.today')::date + 47
               and start_time = '16:00'),
  'availability exposes the series rule');
select t.ok((select count(*) from public.admin_audit_log
             where action = 'sessions_created' and category = 'session'
               and actor_id = '00000000-0000-0000-0000-0000000000ad'
               and (metadata->>'created')::int = 2
               and metadata->>'series_id' = (select j from series_res)->>'series_id') = 1,
  'a weekly batch is one "sessions created" activity entry');
reset role;

-- ---------------------------------------------------------------- bookings, check-in closing time, checked_in_by
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","email":"p2@x.test","role":"authenticated"}', false);
set role authenticated;
insert into ac values ('p2_x', (public.book_session('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000000e1')->>'appointment_id')::uuid);
select t.ok(public.check_in_visit((select v from ac where k = 'p2_x'), (select code from code))->>'code' = 'CHECK_IN_CLOSED',
  'check-in closes N minutes before the session ends');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","email":"p3@x.test","role":"authenticated"}', false);
set role authenticated;
insert into ac values ('p3_x', (public.book_session('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000000e2')->>'appointment_id')::uuid);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(public.advance_visit((select v from ac where k = 'p3_x'), 'arrive')->>'code' = 'CHECK_IN_CLOSED',
  'staff check-in follows the same closing time');
update public.hospital_settings set check_in_closes_minutes = 0 where id = 1;
do $$ begin
  begin
    update public.hospital_settings set check_in_closes_minutes = 241 where id = 1;
    raise exception 'FAIL: closing time over 240 minutes accepted';
  exception when check_violation then raise notice 'PASS: check-in closing time is 0–240 minutes'; end;
end $$;
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","email":"p2@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.check_in_visit((select v from ac where k = 'p2_x'), (select code from code))->>'success')::boolean,
  '0 minutes: check-in stays open until the session ends');
select t.ok((public.get_queue_status((select v from ac where k = 'p2_x'))->>'check_in_closes_at')::timestamp
            = current_setting('t.today')::date + time '15:00',
  'queue status reports when check-in closes');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.advance_visit((select v from ac where k = 'p3_x'), 'arrive')->>'success')::boolean, 'admin marks P3 arrived');
reset role;
select t.ok((select checked_in_by from public.appointments where id = (select v from ac where k = 'p2_x')) = '00000000-0000-0000-0000-0000000000c1',
  'checked_in_by is the patient for a poster check-in');
select t.ok((select checked_in_by from public.appointments where id = (select v from ac where k = 'p3_x')) = '00000000-0000-0000-0000-0000000000ad',
  'checked_in_by is the staff member for a reception check-in');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d3","email":"d3@x.test","role":"authenticated"}', false);
set role authenticated;
update public.appointments set checked_in_by = '00000000-0000-0000-0000-0000000000d3' where id = (select v from ac where k = 'p2_x');
reset role;
select t.ok((select checked_in_by from public.appointments where id = (select v from ac where k = 'p2_x')) = '00000000-0000-0000-0000-0000000000c1',
  'checked_in_by cannot be rewritten directly');

-- ---------------------------------------------------------------- activity: booking and check-in
select t.ok(exists (select 1 from public.admin_audit_log
                    where action = 'booking_created' and category = 'booking' and target_id = (select v from ac where k = 'p2_x')
                      and actor_id = '00000000-0000-0000-0000-0000000000c1'
                      and metadata->>'session_id' = '00000000-0000-0000-0000-0000000008a1'
                      and metadata->>'beneficiary_id' = '00000000-0000-0000-0000-0000000000e1'),
  'a booking writes a "booking created" entry (actor = patient)');
select t.ok(exists (select 1 from public.admin_audit_log
                    where action = 'checked_in' and category = 'check_in' and target_id = (select v from ac where k = 'p3_x')
                      and actor_id = '00000000-0000-0000-0000-0000000000ad'
                      and (metadata->>'by_staff')::boolean and (metadata->>'queue_number')::int = 2),
  'a reception check-in writes a "checked in" entry (by staff, with queue number)');
select t.ok(exists (select 1 from public.admin_audit_log
                    where action = 'checked_in' and target_id = (select v from ac where k = 'p2_x')
                      and not (metadata->>'by_staff')::boolean),
  'a poster check-in is logged as by the patient');

-- ---------------------------------------------------------------- access needs + reception queue
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","email":"p3@x.test","role":"authenticated"}', false);
set role authenticated;
update public.beneficiaries set access_needs = 'Wheelchair user' where id = '00000000-0000-0000-0000-0000000000e2';
select t.ok((select access_needs from public.beneficiaries where id = '00000000-0000-0000-0000-0000000000e2') = 'Wheelchair user',
  'account holder sets access needs');
do $$ begin
  begin
    update public.beneficiaries set access_needs = repeat('x', 201) where id = '00000000-0000-0000-0000-0000000000e2';
    raise exception 'FAIL: 201-character access needs accepted';
  exception when check_violation then raise notice 'PASS: access needs are at most 200 characters'; end;
end $$;
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d3","email":"d3@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((select access_needs from public.beneficiaries where id = '00000000-0000-0000-0000-0000000000e2') = 'Wheelchair user',
  'the patient''s doctor sees their access needs');
create temp table sq as select * from public.staff_session_queue('00000000-0000-0000-0000-0000000008a1');
grant select on sq to public;
select t.ok((select count(*) from sq) = 2
  and (select array_agg(queue_number order by queue_number) from sq) = array[1, 2]
  and (select bool_and(queue_state = 'waiting') from sq),
  'staff queue lists both arrivals in arrival order');
select t.ok((select access_needs = 'Wheelchair user' and year_of_birth = 1990 and dob = '1990-01-01'
                    and holder_name is null and checked_in_by_staff
             from sq where appointment_id = (select v from ac where k = 'p3_x')),
  'staff queue shows access needs, year of birth and a staff check-in');
select t.ok((select not checked_in_by_staff from sq where appointment_id = (select v from ac where k = 'p2_x')),
  'staff queue shows a self check-in');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"d@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(not exists (select 1 from public.beneficiaries where id = '00000000-0000-0000-0000-0000000000e2'),
  'another doctor cannot read the access needs');
do $$ begin
  begin
    perform * from public.staff_session_queue('00000000-0000-0000-0000-0000000008a1');
    raise exception 'FAIL: other doctor read the queue';
  exception when insufficient_privilege then raise notice 'PASS: another doctor cannot read this session''s queue'; end;
end $$;
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"q@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(not exists (select 1 from public.beneficiaries where id = '00000000-0000-0000-0000-0000000000e2'),
  'an unrelated patient cannot read the access needs');
reset role;

-- ---------------------------------------------------------------- session cancelled: activity + notified count
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.create_clinic_sessions('00000000-0000-0000-0000-0000000000d3', current_setting('t.today')::date + 30, 1,
  array[extract(dow from current_setting('t.today')::date + 30)::int], '16:00', '17:00', 5)->>'created')::int = 1,
  'admin creates a session to cancel');
insert into ac select 'cx', id from public.clinic_sessions
  where doctor_id = '00000000-0000-0000-0000-0000000000d3' and session_date = current_setting('t.today')::date + 30 and start_time = '16:00';
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","email":"p2@x.test","role":"authenticated"}', false);
set role authenticated;
insert into ac values ('p2_cx', (public.book_session((select v from ac where k = 'cx'), '00000000-0000-0000-0000-0000000000e1')->>'appointment_id')::uuid);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((public.cancel_clinic_session((select v from ac where k = 'cx'), 'Doctor unwell')->>'cancelled_bookings')::int = 1,
  'admin cancels the booked session');
select t.ok(exists (select 1 from public.admin_audit_log
                    where action = 'session_cancelled' and category = 'session' and target_id = (select v from ac where k = 'cx')
                      and actor_id = '00000000-0000-0000-0000-0000000000ad'
                      and metadata->>'reason' = 'Doctor unwell' and (metadata->>'bookings_cancelled')::int = 1),
  'cancelling a session writes one "session cancelled" entry with the booking count');
select t.ok(not exists (select 1 from public.admin_audit_log
                        where action = 'booking_cancelled' and target_id = (select v from ac where k = 'p2_cx')),
  'its bookings are not logged one by one');
create temp table canc as select * from public.admin_session_cancellations(current_setting('t.today')::date + 30);
grant select on canc to public;
select t.ok((select cancelled_bookings = 1 and patients_to_notify = 1 and patients_notified = 0 and patients_pending = 1
                    and cancel_reason = 'Doctor unwell'
             from canc where session_id = (select v from ac where k = 'cx')),
  'cancellations: 1 booking, 1 patient to tell, still pending');
reset role;
update public.notification_deliveries set status = 'sent'
where appointment_id = (select v from ac where k = 'p2_cx') and event_type = 'visit_cancelled' and channel = 'push';
update public.notification_deliveries set status = 'skipped'
where appointment_id = (select v from ac where k = 'p2_cx') and event_type = 'visit_cancelled' and channel <> 'push';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((select patients_notified = 1 and patients_pending = 0 and patients_not_reached = 0
             from public.admin_session_cancellations(current_setting('t.today')::date + 30)
             where session_id = (select v from ac where k = 'cx')),
  'cancellations: a patient reached on any channel counts as notified');
reset role;

-- ---------------------------------------------------------------- reminders (separate switches) + automatic no-show
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.appointments (id, patient_id, account_holder_id, beneficiary_id, doctor_id, session_id, appointment_date, start_time, status, created_at) values
  ('00000000-0000-0000-0000-0000000009a2', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1',
   '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000008a2',
   current_setting('t.today')::date, '16:00', 'confirmed', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000009a3', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c2',
   '00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000008a3',
   current_setting('t.today')::date + 1, '09:00', 'confirmed', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000009a4', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a2',
   '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000008a4',
   current_setting('t.today')::date - 1, '09:00', 'confirmed', now() - interval '2 days');
select t.ok((select reminder_evening_enabled and reminder_morning_enabled and reminders_enabled
             from public.hospital_settings where id = 1),
  'reminder switches start from reminders_enabled (on)');
update public.hospital_settings
set reminder_evening_hour = 12, reminder_morning_hour = 7,
    reminder_evening_enabled = false, reminder_morning_enabled = true
where id = 1;
select t.ok((select reminders_enabled from public.hospital_settings where id = 1),
  'reminders_enabled stays on while one switch is on');
create temp table hk1 as select public.run_visit_housekeeping() as j;
select t.ok(((select j from hk1)->>'reminders_evening')::int = 0 and ((select j from hk1)->>'reminders_morning')::int >= 1,
  'evening switch off, morning on: only on-the-day reminders are sent');
select t.ok((select reminder_same_day_at is not null from public.appointments where id = '00000000-0000-0000-0000-0000000009a2')
  and (select reminder_day_before_at is null from public.appointments where id = '00000000-0000-0000-0000-0000000009a3'),
  'the on-the-day visit was reminded, tomorrow''s was not');
select t.ok(exists (select 1 from public.admin_audit_log
                    where action = 'reminders_sent' and category = 'automatic' and actor_id is null
                      and metadata->>'kind' = 'morning'
                      and (metadata->>'count')::int = ((select j from hk1)->>'reminders_morning')::int),
  'one "reminders sent" entry per run with the count');
select t.ok((select status = 'no_show' from public.appointments where id = '00000000-0000-0000-0000-0000000009a4'),
  'housekeeping marks yesterday''s missed visit a no-show');
select t.ok(exists (select 1 from public.admin_audit_log
                    where action = 'visit_no_show' and category = 'automatic' and actor_id is null
                      and target_id = '00000000-0000-0000-0000-0000000009a4'),
  'an automatic no-show writes an "automatic" entry');
update public.hospital_settings set reminder_evening_enabled = true, reminder_morning_enabled = false where id = 1;
create temp table hk2 as select public.run_visit_housekeeping() as j;
select t.ok(((select j from hk2)->>'reminders_evening')::int >= 1
  and ((select j from hk2)->>'reminders_morning')::int = 0
  and (select reminder_day_before_at is not null from public.appointments where id = '00000000-0000-0000-0000-0000000009a3'),
  'evening switch on, morning off: the evening-before reminder is sent');
update public.hospital_settings set reminders_enabled = false where id = 1;
select t.ok((select not reminder_evening_enabled and not reminder_morning_enabled from public.hospital_settings where id = 1),
  'switching reminders_enabled off (older clients) turns both off');
update public.hospital_settings set reminders_enabled = true where id = 1;
select t.ok((select reminder_evening_enabled and reminder_morning_enabled from public.hospital_settings where id = 1),
  'and on again turns both on');

-- ---------------------------------------------------------------- activity log is read-only for clients
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
do $$ begin
  begin
    insert into public.admin_audit_log (action, target_type, category) values ('fake', 'x', 'staff');
    raise exception 'FAIL: admin inserted into the activity log';
  exception when insufficient_privilege then raise notice 'PASS: even admins cannot write the activity log directly'; end;
  begin
    perform public.log_activity('staff', 'fake', 'x', null, '{}', null);
    raise exception 'FAIL: admin called log_activity';
  exception when insufficient_privilege then raise notice 'PASS: log_activity is not callable by clients'; end;
end $$;
select t.ok((select count(*) from public.admin_activity('check_in', 200)) >= 3
  and (select bool_and(category = 'check_in') from public.admin_activity('check_in', 200)),
  'admin reads activity filtered by category');
select t.ok((select actor_name = 'Admin' and patient_name = 'Remi' and doctor_name = 'Doc Three' and actor_role = 'admin'
             from public.admin_activity('check_in', 200)
             where action = 'checked_in' and target_id = (select v from ac where k = 'p3_x')),
  'activity resolves actor, patient and doctor names');
select t.ok((select bool_and(category = 'settings') from public.admin_activity(null, 200) where action like 'hospital_%_updated')
  and (select bool_and(category = 'accounts') from public.admin_activity(null, 200) where action = 'user_role_changed')
  and (select bool_and(category = 'staff') from public.admin_activity(null, 200) where action = 'user_invited'),
  'existing audit actions map to Settings / Accounts / Staff');
select t.ok((select target_name from public.admin_activity(null, 200)
             where action = 'user_role_changed' and target_id = '00000000-0000-0000-0000-0000000001a1' limit 1) = 'Una Admin',
  'profile actions resolve the account name');
do $$ begin
  begin
    perform * from public.admin_activity('nonsense');
    raise exception 'FAIL: unknown category accepted';
  exception when invalid_parameter_value then raise notice 'PASS: unknown activity category is rejected'; end;
end $$;
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","email":"p2@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok(not exists (select 1 from public.admin_audit_log), 'patients cannot read the activity log');
reset role;

-- ---------------------------------------------------------------- admin appointments
-- A waiting waitlist entry on the full upcoming session 6a3.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","email":"p2@x.test","role":"authenticated"}', false);
set role authenticated;
insert into ac values ('p2_wait2', (public.join_waitlist('00000000-0000-0000-0000-0000000006a3', '00000000-0000-0000-0000-0000000000e1')->>'entry_id')::uuid);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
do $$
declare
  p text;
  c record;
  n int;
begin
  foreach p in array array['today', 'upcoming', 'past'] loop
    select * into c from public.admin_appointment_counts(p);
    select count(*) into n from public.admin_appointments(p, null, null, 200);
    perform t.ok(c.total = n and c.total = c.booked + c.checked_in + c.seen + c.no_show + c.cancelled + c.waitlist,
      format('appointment counts match the rows (%s)', p));
    select count(*) into n from public.admin_appointments(p, 'cancelled', null, 200);
    perform t.ok(n = c.cancelled, format('status filter matches its count (%s, cancelled)', p));
  end loop;
end $$;
select t.ok((select count(*) from public.admin_appointments('today', 'checked_in', null, 200)
             where id in ((select v from ac where k = 'p2_x'), (select v from ac where k = 'p3_x'))) = 2,
  'checked-in visits today show as checked_in');
select t.ok((select status = 'booked' from public.admin_appointments('today', null, null, 200)
             where id = '00000000-0000-0000-0000-0000000009a2'),
  'a confirmed visit not yet arrived shows as booked');
select t.ok((select kind = 'waitlist' and status = 'waitlist' and waitlist_position = 1 and patient_name = 'Pia'
                    and doctor_name = 'Doc Three' and specialty = 'GP' and year_of_birth = 1990
             from public.admin_appointments('upcoming', 'waitlist', null, 200)
             where id = (select v from ac where k = 'p2_wait2')),
  'waitlist entries appear as "waitlist" rows with their place');
select t.ok((select status = 'no_show' from public.admin_appointments('past', 'no_show', null, 200)
             where id = '00000000-0000-0000-0000-0000000009a4'),
  'past no-shows are listed under past');
select t.ok((select bool_and(doctor_name = 'Doc Three') and count(*) > 0 from public.admin_appointments('upcoming', null, 'doc three', 200)),
  'search by doctor name');
select t.ok((select bool_and(relationship = 'child' and holder_name = 'Pat Renamed') and count(*) > 0
             from public.admin_appointments('upcoming', null, 'Pat Renamed', 200) where patient_name = 'Kiddo'),
  'search by account holder name; family rows carry the holder''s name');
select t.ok((select count(*) from public.admin_appointments('upcoming', null, '%', 200)) = 0
  and (select total from public.admin_appointment_counts('upcoming', '%')) = 0,
  'appointment search treats % literally');
do $$ begin
  begin
    perform * from public.admin_appointments('yesterday');
    raise exception 'FAIL: unknown period accepted';
  exception when invalid_parameter_value then raise notice 'PASS: unknown appointment period is rejected'; end;
  begin
    perform * from public.admin_appointments('today', 'lost');
    raise exception 'FAIL: unknown status accepted';
  exception when invalid_parameter_value then raise notice 'PASS: unknown appointment status is rejected'; end;
end $$;
reset role;

-- ---------------------------------------------------------------- patient directory + roster
create temp table expect_pia as
select count(*) filter (where status = 'completed')::int as seen,
       count(*) filter (where status = 'no_show')::int as no_show,
       max(appointment_date) filter (where status = 'completed') as last_visit
from public.appointments where account_holder_id = '00000000-0000-0000-0000-0000000000c1';
grant select on expect_pia to public;
create temp table expect_d3 as
select count(*)::int as n from public.clinic_sessions
where doctor_id = '00000000-0000-0000-0000-0000000000d3' and status = 'scheduled'
  and session_date between date_trunc('week', public.hospital_now())::date and date_trunc('week', public.hospital_now())::date + 6;
grant select on expect_d3 to public;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
select t.ok((select visit_count = (select seen from expect_pia) and no_show_count = (select no_show from expect_pia)
                    and visit_count >= 1 and no_show_count >= 1
                    and last_visit_date is not distinct from (select last_visit from expect_pia)
                    and dob = '1990-01-01' and email = 'p2@x.test' and total_count = 1
             from public.admin_patient_directory('Pia')),
  'patient directory: visits, no-shows, last visit and date of birth');
select t.ok((select full_name from public.admin_patient_directory('+15551234567')) = 'Pat Renamed',
  'patient directory searches by phone');
select t.ok(not exists (select 1 from public.admin_patient_directory(null, 100) where id = '00000000-0000-0000-0000-0000000000d3'),
  'patient directory lists patients only');
select t.ok((select role = 'doctor' and specialty = 'GP' and email = 'd3@x.test' and sessions_this_week = (select n from expect_d3)
             from public.admin_roster_staff() where id = '00000000-0000-0000-0000-0000000000d3'),
  'roster: doctor with email, specialty and sessions this week');
select t.ok((select role = 'admin' and sessions_this_week is null from public.admin_roster_staff()
             where id = '00000000-0000-0000-0000-0000000000ad')
  and not exists (select 1 from public.admin_roster_staff() where role = 'patient'),
  'roster: admins included (no session count), patients excluded');
reset role;

-- ---------------------------------------------------------------- visit report
create temp table expect_rep as
select
  (select count(*)::int from public.appointments a join public.clinic_sessions s on s.id = a.session_id
   where a.appointment_date between current_setting('t.today')::date - 7 and current_setting('t.today')::date + 60
     and s.status <> 'cancelled' and a.status = 'cancelled') as cancelled_kept,
  (select count(*)::int from public.appointments a
   where a.session_id is not null and a.status = 'cancelled'
     and a.appointment_date between current_setting('t.today')::date - 7 and current_setting('t.today')::date + 60) as cancelled_all,
  (select count(*)::int from public.appointments a join public.clinic_sessions s on s.id = a.session_id
   where a.appointment_date between current_setting('t.today')::date - 7 and current_setting('t.today')::date + 60
     and s.status <> 'cancelled' and a.status <> 'cancelled') as booked,
  (select sum(capacity)::int from public.clinic_sessions
   where session_date between current_setting('t.today')::date - 7 and current_setting('t.today')::date + 60
     and status = 'scheduled') as capacity;
grant select on expect_rep to public;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","email":"a@x.test","role":"authenticated"}', false);
set role authenticated;
create temp table rep2 as select public.visit_report(current_setting('t.today')::date - 7, current_setting('t.today')::date + 60) as j;
grant select on rep2 to public;
select t.ok((select j->'totals' from rep2) ?& array['booked', 'seen', 'no_show', 'cancelled', 'upcoming', 'avg_wait_minutes', 'avg_visit_minutes']
  and (select bool_and(d ?& array['doctor_id', 'name', 'booked', 'seen', 'no_show', 'cancelled', 'avg_wait_minutes'])
       from jsonb_array_elements((select j->'doctors' from rep2)) d)
  and (select bool_and(d ?& array['date', 'booked', 'seen', 'no_show'])
       from jsonb_array_elements((select j->'days' from rep2)) d),
  'visit report keeps every existing field');
select t.ok(((select j->'totals'->>'cancelled' from rep2))::int = (select cancelled_kept from expect_rep)
  and (select cancelled_all > cancelled_kept from expect_rep),
  'visit report leaves out visits on cancelled sessions');
select t.ok(((select j->'totals'->>'booked' from rep2))::int = (select booked from expect_rep)
  and ((select j->'totals'->>'capacity' from rep2))::int = (select capacity from expect_rep)
  and ((select j->'totals'->>'places_filled_pct' from rep2))::numeric
      = round(100.0 * (select booked from expect_rep) / (select capacity from expect_rep), 1),
  'visit report: places filled = booked places / capacity of non-cancelled sessions');
select t.ok(((select j->'totals'->>'attendance_pct' from rep2))::numeric
      = round(100.0 * ((select j->'totals'->>'seen' from rep2))::int / ((select j->'totals'->>'booked' from rep2))::int, 1)
  and ((select j->'totals'->>'sessions' from rep2))::int > 0,
  'visit report: attendance = seen / booked, with a session count');
select t.ok((select d->>'specialty' = 'GP' and (d->>'sessions')::int > 0 and d ? 'places_filled_pct' and d ? 'no_show_pct'
             from jsonb_array_elements((select j->'doctors' from rep2)) d
             where d->>'doctor_id' = '00000000-0000-0000-0000-0000000000d3'),
  'visit report: per-doctor sessions, specialty and rates');
reset role;

update public.hospital_settings set time_zone = current_setting('TimeZone') where id = 1;

\echo ALL TESTS PASSED
