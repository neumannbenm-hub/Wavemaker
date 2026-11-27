-- A single call the app uses to learn who the signed-in user is and what
-- they may do. Security definer so it works before MFA is passed (it reveals
-- only the caller's own roles).
create function public.my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'person_id', p.id,
    'full_name', p.full_name,
    'email', p.email,
    'mfa_required', app.mfa_required(p.id),
    'mfa_ok', app.mfa_ok(),
    'is_owner', app.is_owner(),
    'language', coalesce((select language from public.user_preferences up where up.person_id = p.id), 'en'),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role', m.role,
        'all_properties', m.all_properties,
        'property', pr.name,
        'property_group', pg.name
      ) order by m.role)
      from public.memberships m
      left join public.properties pr on pr.id = m.property_id
      left join public.property_groups pg on pg.id = m.property_group_id
      where m.person_id = p.id and m.archived_at is null
    ), '[]'::jsonb)
  )
  from public.people p
  where p.user_id = auth.uid() and p.archived_at is null and p.active
$$;
revoke all on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;

-- Let a signed-in person set their own language.
create function public.set_my_language(p_language text) returns void
language plpgsql security definer set search_path = '' as $$
declare pid uuid := app.current_person_id();
begin
  if pid is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  insert into public.user_preferences (person_id, language) values (pid, p_language)
  on conflict (person_id) do update set language = excluded.language;
end $$;
revoke all on function public.set_my_language(text) from public, anon;
grant execute on function public.set_my_language(text) to authenticated;
