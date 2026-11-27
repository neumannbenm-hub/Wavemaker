-- A manager checking an assignment needs to know when that person is busy,
-- even at properties the manager can't see. This returns busy times only:
-- jobs at properties the caller can't see show as "Another job".
create function public.person_busy(p_person uuid, p_from timestamptz, p_to timestamptz)
returns table (job_id uuid, title text, property_name text, starts_at timestamptz, minutes integer,
               latitude numeric, longitude numeric, timezone text)
language sql stable security definer set search_path = '' as $$
  select j.id,
         case when app.has_role(j.property_id) then coalesce(nullif(j.title, ''), j.kind) else 'Another job' end,
         case when app.has_role(j.property_id) then p.name else 'another property' end,
         coalesce(j.scheduled_start, j.window_start), j.estimated_minutes,
         p.latitude, p.longitude, p.timezone
  from public.jobs j join public.properties p on p.id = j.property_id
  where j.assignee_person_id = p_person and j.archived_at is null
    and j.status not in ('cancelled', 'completed')
    and coalesce(j.scheduled_start, j.window_start) < p_to
    and coalesce(j.scheduled_start, j.window_start) + make_interval(mins => j.estimated_minutes) > p_from
    and (app.manages_person(p_person) or p_person = app.current_person_id())
$$;
revoke all on function public.person_busy(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.person_busy(uuid, timestamptz, timestamptz) to authenticated;
