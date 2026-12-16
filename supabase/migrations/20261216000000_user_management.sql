-- =========================================================================
-- User management: invite codes for any staff role, admin user list and
-- role changes
-- Runs after 20261215000000_in_clinic_appointment_type.sql.
--
--   * doctor_invites gains `role` ('doctor' | 'admin'). Specialty is only
--     required for doctor invites. The table keeps its name so the Roster's
--     doctor invites keep working.
--   * claim_user_invite(code) grants the invite's role (claim_doctor_invite
--     now delegates to it).
--   * Invite audit entries are `user_invited` (method 'code') and
--     `user_invite_revoked`. Email invites are logged by the admin-users Edge
--     Function (method 'email').
--   * admin_list_users / admin_get_user: every account with its sign-in email
--     and whether the invite has been accepted (auth.users is not readable by
--     clients).
--   * admin_set_user_role(user, role, specialty, department): admins change
--     other people's roles; doctors' history is kept when they are demoted.
--   * The last active admin can't be demoted or deactivated (trigger).
--   * admin_find_auth_user(email): service role only (the Edge Function
--     checks for an existing account before inviting).
--
-- Idempotent: safe to re-run.
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. Invite codes for doctors and admins
-- -------------------------------------------------------------------------
alter table public.doctor_invites
  add column if not exists role text not null default 'doctor';

alter table public.doctor_invites
  alter column specialty drop not null;

alter table public.doctor_invites
  drop constraint if exists doctor_invites_role_check;
alter table public.doctor_invites
  add constraint doctor_invites_role_check
  check (role in ('doctor', 'admin'));

alter table public.doctor_invites
  drop constraint if exists doctor_invites_doctor_specialty_check;
alter table public.doctor_invites
  add constraint doctor_invites_doctor_specialty_check
  check (role <> 'doctor' or nullif(trim(specialty), '') is not null);

-- One entry per invite, whatever the role. Rows logged before this migration
-- keep their doctor_invite_* actions.
create or replace function public.audit_doctor_invite_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_admin_audit(
      'user_invited',
      'doctor_invite',
      new.id,
      jsonb_strip_nulls(jsonb_build_object(
        'email', new.email,
        'role', new.role,
        'method', 'code',
        'specialty', new.specialty,
        'code', new.code
      ))
    );
  elsif tg_op = 'UPDATE'
    and new.status = 'revoked'
    and old.status is distinct from new.status then
    perform public.log_admin_audit(
      'user_invite_revoked',
      'doctor_invite',
      new.id,
      jsonb_build_object('email', new.email, 'role', new.role, 'code', new.code)
    );
  end if;
  return new;
end;
$$;

create or replace function public.claim_user_invite(p_code text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite public.doctor_invites%rowtype;
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt()->>'email', '')));
begin
  if v_uid is null then
    return json_build_object('success', false, 'message', 'Not authenticated');
  end if;

  perform public.assert_active_caller();

  select * into v_invite
  from public.doctor_invites
  where upper(trim(code)) = upper(trim(p_code))
  limit 1
  for update;

  -- Same message for "no such code" and "code for someone else" so codes
  -- cannot be probed.
  if not found or lower(trim(v_invite.email)) <> v_email then
    return json_build_object(
      'success', false,
      'message', 'Invalid invite code for this account. Sign in with the email address the invite was sent to.'
    );
  end if;

  if v_invite.status <> 'pending' then
    return json_build_object('success', false, 'message', 'Invite code has already been ' || v_invite.status || '.');
  end if;

  if v_invite.expires_at < now() then
    update public.doctor_invites set status = 'expired' where id = v_invite.id;
    return json_build_object('success', false, 'message', 'This invite code has expired.');
  end if;

  update public.profiles
  set role = v_invite.role
  where id = v_uid;

  if v_invite.role = 'doctor' then
    insert into public.doctors (id, specialty, department, bio, consultation_fee, years_experience, is_active)
    values (
      v_uid,
      v_invite.specialty,
      coalesce(nullif(trim(v_invite.department), ''), 'Outpatients'),
      v_invite.bio,
      coalesce(v_invite.consultation_fee, 0),
      coalesce(v_invite.years_experience, 0),
      true
    )
    on conflict (id) do update
    set specialty = excluded.specialty,
        department = excluded.department,
        bio = excluded.bio,
        consultation_fee = excluded.consultation_fee,
        years_experience = excluded.years_experience,
        is_active = true;
  end if;

  update public.doctor_invites
  set status = 'accepted',
      accepted_by = v_uid
  where id = v_invite.id;

  return json_build_object(
    'success', true,
    'role', v_invite.role,
    'message', case v_invite.role
      when 'doctor' then 'Doctor profile activated successfully.'
      else 'Administrator access activated successfully.'
    end
  );
end;
$$;

create or replace function public.claim_doctor_invite(p_code text)
returns json
language sql
security definer
set search_path = public
as $$
  select public.claim_user_invite(p_code);
$$;

revoke execute on function public.claim_user_invite(text) from public, anon;
grant execute on function public.claim_user_invite(text) to authenticated;
revoke execute on function public.claim_doctor_invite(text) from public, anon;
grant execute on function public.claim_doctor_invite(text) to authenticated;

-- -------------------------------------------------------------------------
-- 2. Always keep one active admin
-- -------------------------------------------------------------------------
create or replace function public.guard_last_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.role = 'admin' and old.is_active
     and (new.role is distinct from 'admin' or not new.is_active) then
    -- Locks the other admins so two admins can't demote each other at once.
    perform 1
    from public.profiles
    where role = 'admin' and is_active and id <> old.id
    for update;
    if not found then
      raise exception 'The last active administrator cannot be demoted or deactivated.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_last_admin on public.profiles;
create trigger profiles_guard_last_admin
  before update of role, is_active on public.profiles
  for each row execute function public.guard_last_admin();

revoke execute on function public.guard_last_admin() from public, anon, authenticated;

-- -------------------------------------------------------------------------
-- 3. Admin user list
-- -------------------------------------------------------------------------
create or replace function public.admin_list_users(
  p_search text default null,
  p_role text default null,
  p_include_inactive boolean default true,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id uuid,
  full_name text,
  email text,
  role text,
  is_active boolean,
  phone text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  email_confirmed boolean,
  specialty text,
  department text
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
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;
  perform public.assert_active_caller();
  if public.current_role() is distinct from 'admin' then
    raise exception 'Only administrators can list users.' using errcode = '42501';
  end if;
  if p_role is not null and p_role not in ('patient', 'doctor', 'admin') then
    raise exception 'Unknown role: %', p_role using errcode = '22023';
  end if;

  if v_term is not null then
    v_pattern := '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select
    p.id,
    p.full_name,
    u.email::text,
    p.role,
    p.is_active,
    p.phone,
    p.created_at,
    u.last_sign_in_at,
    u.email_confirmed_at is not null,
    d.specialty,
    d.department
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.doctors d on d.id = p.id
  where (p_role is null or p.role = p_role)
    and (coalesce(p_include_inactive, true) or p.is_active)
    and (
      v_pattern is null
      or p.full_name ilike v_pattern escape '\'
      or u.email ilike v_pattern escape '\'
      or p.phone ilike v_pattern escape '\'
    )
  order by p.created_at desc nulls last, p.id
  limit greatest(1, least(coalesce(p_limit, 50), 100))
  offset greatest(0, coalesce(p_offset, 0));
end;
$$;

create or replace function public.admin_get_user(p_user_id uuid)
returns table (
  id uuid,
  full_name text,
  email text,
  role text,
  is_active boolean,
  phone text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  email_confirmed boolean,
  specialty text,
  department text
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
    raise exception 'Only administrators can view users.' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.full_name,
    u.email::text,
    p.role,
    p.is_active,
    p.phone,
    p.created_at,
    u.last_sign_in_at,
    u.email_confirmed_at is not null,
    d.specialty,
    d.department
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.doctors d on d.id = p.id
  where p.id = p_user_id;
end;
$$;

revoke execute on function public.admin_list_users(text, text, boolean, int, int) from public, anon;
grant execute on function public.admin_list_users(text, text, boolean, int, int) to authenticated;
revoke execute on function public.admin_get_user(uuid) from public, anon;
grant execute on function public.admin_get_user(uuid) to authenticated;

-- -------------------------------------------------------------------------
-- 4. Admin role changes
-- -------------------------------------------------------------------------
create or replace function public.admin_set_user_role(
  p_user_id uuid,
  p_role text,
  p_specialty text default null,
  p_department text default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_target public.profiles%rowtype;
  v_specialty text := nullif(trim(coalesce(p_specialty, '')), '');
  v_department text := nullif(trim(coalesce(p_department, '')), '');
  v_upcoming int := 0;
begin
  if v_uid is null then
    return json_build_object('success', false, 'code', 'NOT_AUTHENTICATED');
  end if;
  perform public.assert_active_caller();
  if public.current_role() is distinct from 'admin' then
    return json_build_object('success', false, 'code', 'FORBIDDEN');
  end if;
  if p_role is null or p_role not in ('patient', 'doctor', 'admin') then
    return json_build_object('success', false, 'code', 'INVALID_INPUT', 'message', 'Choose patient, doctor or admin.');
  end if;
  if p_user_id = v_uid then
    return json_build_object('success', false, 'code', 'CANNOT_CHANGE_OWN_ROLE',
      'message', 'You cannot change your own role.');
  end if;
  if length(coalesce(v_department, '')) > 80 then
    return json_build_object('success', false, 'code', 'INVALID_INPUT',
      'message', 'Keep the department under 80 characters.');
  end if;

  select * into v_target from public.profiles where id = p_user_id for update;
  if not found then
    return json_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'User not found.');
  end if;
  if v_target.role = p_role then
    return json_build_object('success', true, 'role', p_role, 'unchanged', true);
  end if;
  if p_role = 'doctor'
     and v_specialty is null
     and not exists (select 1 from public.doctors d where d.id = p_user_id) then
    return json_build_object('success', false, 'code', 'SPECIALTY_REQUIRED',
      'message', 'Enter a specialty for the new doctor.');
  end if;

  begin
    -- Role first: guard_last_admin may refuse it, undoing this whole block.
    update public.profiles set role = p_role where id = p_user_id;

    if p_role = 'doctor' then
      update public.doctors d
      set is_active = true,
          is_accepting_bookings = true,
          specialty = coalesce(v_specialty, d.specialty),
          department = coalesce(v_department, d.department)
      where d.id = p_user_id;
      if not found then
        insert into public.doctors (id, specialty, department, is_active)
        values (p_user_id, v_specialty, coalesce(v_department, 'Outpatients'), true);
      end if;
    elsif v_target.role = 'doctor' then
      -- Kept (not deleted) so past visits and sessions still show the doctor.
      update public.doctors
      set is_active = false,
          is_accepting_bookings = false
      where id = p_user_id;

      select count(*) into v_upcoming
      from public.appointments a
      where a.doctor_id = p_user_id
        and a.status in ('pending', 'confirmed')
        and a.appointment_date >= (public.hospital_now())::date;
    end if;
  exception when insufficient_privilege then
    return json_build_object('success', false, 'code', 'LAST_ADMIN',
      'message', 'The last active administrator cannot be demoted.');
  end;

  perform public.log_admin_audit(
    'user_role_changed',
    'profile',
    p_user_id,
    jsonb_build_object('from', v_target.role, 'to', p_role)
  );

  return json_build_object('success', true, 'role', p_role, 'upcoming_visits', v_upcoming);
end;
$$;

revoke execute on function public.admin_set_user_role(uuid, text, text, text) from public, anon;
grant execute on function public.admin_set_user_role(uuid, text, text, text) to authenticated;

-- -------------------------------------------------------------------------
-- 5. Edge Function helper (service role only)
-- -------------------------------------------------------------------------
create or replace function public.admin_find_auth_user(p_email text)
returns table (id uuid, email_confirmed boolean)
language sql
stable
security definer
set search_path = public
as $$
  select u.id, u.email_confirmed_at is not null
  from auth.users u
  where lower(u.email) = lower(trim(p_email))
  limit 1;
$$;

revoke execute on function public.admin_find_auth_user(text) from public, anon, authenticated;
grant execute on function public.admin_find_auth_user(text) to service_role;
