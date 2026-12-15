-- Patients could not see doctors' names: the app reads them from profiles, and
-- profiles RLS only exposes your own row (plus staff access). The doctor list,
-- "first available", visit details and check-in all showed "Doctor" instead.
--
-- Publish only a doctor's name and account state, never the rest of their
-- profile (phone, address, emergency contact). Like the other public views,
-- this runs as its owner and answers active signed-in users only.

create or replace view public.doctor_directory as
select d.id, p.full_name, p.is_active
from public.doctors d
join public.profiles p on p.id = d.id
where (select public.is_active_user());

comment on view public.doctor_directory is
  'Doctor names for every signed-in user; profiles RLS hides other people''s rows.';

revoke all on public.doctor_directory from public, anon;
grant select on public.doctor_directory to authenticated;
