-- =============================================================================
-- Add people from the app (People → Add person).
--
-- Plain-language summary:
--   * public.add_person: the Owner adds someone with a name, email, role and
--     where they work (one property, a property group or everywhere). It runs
--     as the signed-in Owner, so the normal row-level security still applies.
--     Nobody can be added as a second Owner.
--   * The web app then asks Supabase to email them a sign-in invitation.
--   * public.link_my_person: the first time someone signs in, their login is
--     matched to the person the Owner added, by their (confirmed) email.
-- =============================================================================

create function public.add_person(
  p_full_name text,
  p_email text,
  p_role public.app_role,
  p_property uuid default null,
  p_group uuid default null,
  p_all_properties boolean default false,
  p_phone text default null,
  p_employment_type text default 'employee',
  p_language text default 'en'
) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_email text := lower(btrim(p_email));
  v_person uuid;
begin
  if not app.is_owner() then
    raise exception 'Only the Owner can add people.' using errcode = '42501';
  end if;
  if p_role = 'owner' then
    raise exception 'There is only one Owner. Choose another role.' using errcode = '22023';
  end if;
  if (p_all_properties::int + (p_property is not null)::int + (p_group is not null)::int) <> 1 then
    raise exception 'Choose one property, one group, or all properties.' using errcode = '22023';
  end if;
  if p_language not in ('en', 'es') then
    raise exception 'Language must be English or Spanish.' using errcode = '22023';
  end if;
  if exists (select 1 from public.people where lower(email) = v_email and archived_at is null) then
    raise exception 'Someone with that email is already in People.' using errcode = '23505';
  end if;

  insert into public.people (full_name, email, phone, employment_type)
    values (btrim(p_full_name), v_email, nullif(btrim(coalesce(p_phone, '')), ''), p_employment_type)
    returning id into v_person;
  insert into public.memberships (person_id, role, property_id, property_group_id, all_properties)
    values (v_person, p_role, p_property, p_group, p_all_properties);
  insert into public.user_preferences (person_id, language) values (v_person, p_language);
  return v_person;
end $$;
revoke all on function public.add_person(text, text, public.app_role, uuid, uuid, boolean, text, text, text) from public, anon;
grant execute on function public.add_person(text, text, public.app_role, uuid, uuid, boolean, text, text, text) to authenticated;

-- Match a signed-in login to the person the Owner added, by confirmed email.
-- Does nothing if the login is already matched (or was matched to someone archived).
create function public.link_my_person() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_person uuid;
begin
  if v_uid is null then return null; end if;
  select id into v_person from public.people where user_id = v_uid;
  if found then return v_person; end if;
  select lower(email) into v_email from auth.users where id = v_uid and email_confirmed_at is not null;
  if v_email is null then return null; end if;
  update public.people set user_id = v_uid
    where user_id is null and archived_at is null and active and lower(email) = v_email
    returning id into v_person;
  return v_person;
end $$;
revoke all on function public.link_my_person() from public, anon;
grant execute on function public.link_my_person() to authenticated;
