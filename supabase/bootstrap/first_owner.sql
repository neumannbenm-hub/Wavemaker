-- One-time setup: make the person who signs in with this email the Owner (all properties).
-- Run by the "Set up database" GitHub action with your email, AFTER you've invited
-- yourself in Supabase (Authentication → Users → Invite user).
-- Safe to run again: it never adds a second person for the same email.
--   psql "$SUPABASE_DB_URL" -v owner_email=you@example.com -v owner_name='Your Name' -f supabase/bootstrap/first_owner.sql
\set ON_ERROR_STOP on
select set_config('bg.owner_email', lower(btrim(:'owner_email')), false),
       set_config('bg.owner_name', btrim(:'owner_name'), false);

do $$
declare
  v_email text := current_setting('bg.owner_email');
  v_name text := nullif(current_setting('bg.owner_name'), '');
  v_user uuid;
  v_person uuid;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'That does not look like an email address.';
  end if;
  select id into v_user from auth.users where lower(email) = v_email;
  if v_user is null then
    raise exception 'No Supabase user with that email yet. Invite yourself first: Supabase → Authentication → Users → Invite user.';
  end if;
  if exists (select 1 from public.memberships m join public.people p on p.id = m.person_id
             where m.role = 'owner' and m.archived_at is null and lower(p.email) <> v_email) then
    raise exception 'Someone else is already the Owner. Add more people from the app instead.';
  end if;

  select id into v_person from public.people where lower(email) = v_email and archived_at is null;
  if v_person is null then
    insert into public.people (user_id, full_name, email, employment_type)
      values (v_user, coalesce(v_name, split_part(v_email, '@', 1)), v_email, 'employee')
      returning id into v_person;
  else
    update public.people set user_id = v_user where id = v_person and user_id is null;
  end if;

  if not exists (select 1 from public.memberships where person_id = v_person and role = 'owner' and archived_at is null) then
    insert into public.memberships (person_id, role, all_properties) values (v_person, 'owner', true);
  end if;
  insert into public.user_preferences (person_id) values (v_person) on conflict (person_id) do nothing;
  raise notice 'Done: % is the Owner. Sign in at your app address; you will be asked to set up two-step sign-in.', v_email;
end $$;
