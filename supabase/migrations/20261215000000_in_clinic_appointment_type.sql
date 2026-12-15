-- Product supports in-clinic visits only (telehealth / home-visit removed).

update public.appointments
set appointment_type = 'in-clinic',
    video_url = null
where appointment_type is distinct from 'in-clinic';

-- The original check was unnamed, so drop every check that mentions appointment_type.
do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'appointments'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%appointment_type%'
  loop
    execute format(
      'alter table public.appointments drop constraint %I',
      constraint_name
    );
  end loop;
end $$;

alter table public.appointments
  add constraint appointments_appointment_type_check
  check (appointment_type = 'in-clinic');
