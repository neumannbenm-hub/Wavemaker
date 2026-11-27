-- Who to alert about an urgent problem at a property: the Owner, plus GMs and
-- housekeeping leads for that property. Callable by anyone with a role there.
create function public.property_managers(p_property uuid) returns table (person_id uuid, role public.app_role)
language sql stable security definer set search_path = '' as $$
  select distinct m.person_id, m.role
  from public.memberships m
  left join public.properties p on p.id = p_property
  where app.has_role(p_property)
    and m.archived_at is null
    and m.role in ('owner', 'gm', 'hk_lead')
    and (m.all_properties or m.property_id = p_property or (m.property_group_id is not null and m.property_group_id = p.group_id))
$$;
revoke all on function public.property_managers(uuid) from public, anon;
grant execute on function public.property_managers(uuid) to authenticated;
