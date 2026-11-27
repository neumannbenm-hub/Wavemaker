-- =============================================================================
-- Reservation sync and turnover reconciliation (Phase 1d/1e).
-- Called only by the worker (service role). Idempotent: running the same sync
-- twice changes nothing the second time.
-- =============================================================================

-- Upsert a batch of reservations for one booking system.
-- rows: [{external_id, property_id, unit_id, check_in, check_out, check_in_time,
--         check_out_time, status, guest_name, guest_count, source_updated_at}]
create function app.upsert_reservations(p_system public.pms_system, rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  changed integer := 0;
  inserted integer := 0;
  r jsonb;
  existing public.reservations;
  res_id uuid;
begin
  for r in select x from jsonb_array_elements(rows) x loop
    select * into existing from public.reservations where system = p_system and external_id = r ->> 'external_id';
    if existing.id is null then
      insert into public.reservations (property_id, unit_id, system, external_id, check_in, check_out, check_in_time, check_out_time,
          status, guest_name, guest_count, source_updated_at, last_synced_at)
        values ((r ->> 'property_id')::uuid, (r ->> 'unit_id')::uuid, p_system, r ->> 'external_id', (r ->> 'check_in')::date,
          (r ->> 'check_out')::date, (r ->> 'check_in_time')::time, (r ->> 'check_out_time')::time, r ->> 'status',
          r ->> 'guest_name', (r ->> 'guest_count')::integer, (r ->> 'source_updated_at')::timestamptz, now())
        returning id into res_id;
      insert into public.external_refs (system, entity_type, external_id, entity_id)
        values (p_system::text, 'reservation', r ->> 'external_id', res_id)
        on conflict (system, entity_type, external_id) do update set last_synced_at = now();
      inserted := inserted + 1;
    elsif existing.check_in is distinct from (r ->> 'check_in')::date
       or existing.check_out is distinct from (r ->> 'check_out')::date
       or existing.check_in_time is distinct from (r ->> 'check_in_time')::time
       or existing.check_out_time is distinct from (r ->> 'check_out_time')::time
       or existing.status is distinct from r ->> 'status'
       or existing.guest_name is distinct from r ->> 'guest_name'
       or existing.guest_count is distinct from (r ->> 'guest_count')::integer
       or existing.unit_id is distinct from (r ->> 'unit_id')::uuid
       or existing.property_id is distinct from (r ->> 'property_id')::uuid then
      update public.reservations set
        property_id = (r ->> 'property_id')::uuid, unit_id = (r ->> 'unit_id')::uuid,
        check_in = (r ->> 'check_in')::date, check_out = (r ->> 'check_out')::date,
        check_in_time = (r ->> 'check_in_time')::time, check_out_time = (r ->> 'check_out_time')::time,
        status = r ->> 'status', guest_name = r ->> 'guest_name', guest_count = (r ->> 'guest_count')::integer,
        source_updated_at = (r ->> 'source_updated_at')::timestamptz, last_synced_at = now()
      where id = existing.id;
      changed := changed + 1;
    else
      update public.reservations set last_synced_at = now() where id = existing.id;
    end if;
    existing := null;
  end loop;
  return jsonb_build_object('inserted', inserted, 'changed', changed);
end $$;

-- Make the generated turnovers for one property match `desired`
-- ([{reservation_out_id, reservation_in_id, unit_id, window_start, window_end, estimated_minutes}]).
-- Jobs already completed are never touched. Returns the jobs that moved while
-- someone was assigned (so they can be told).
create function app.apply_turnovers(p_property uuid, desired jsonb, p_from date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d jsonb;
  j public.jobs;
  created integer := 0;
  updated integer := 0;
  cancelled integer := 0;
  moved jsonb := '[]'::jsonb;
  prop_name text;
begin
  select name into prop_name from public.properties where id = p_property;
  for d in select x from jsonb_array_elements(desired) x loop
    select * into j from public.jobs
      where kind = 'turnover' and reservation_out_id = (d ->> 'reservation_out_id')::uuid and archived_at is null;
    if j.id is null then
      insert into public.jobs (kind, title, property_id, unit_id, window_start, window_end, estimated_minutes,
          reservation_out_id, reservation_in_id, source, status, is_sample)
        values ('turnover', 'Turnover · ' || prop_name, p_property, (d ->> 'unit_id')::uuid,
          (d ->> 'window_start')::timestamptz, (d ->> 'window_end')::timestamptz, (d ->> 'estimated_minutes')::integer,
          (d ->> 'reservation_out_id')::uuid, (d ->> 'reservation_in_id')::uuid, 'generated', 'unassigned',
          coalesce((select is_sample from public.properties where id = p_property), false));
      created := created + 1;
    elsif j.status <> 'completed' and (
        j.window_start is distinct from (d ->> 'window_start')::timestamptz
        or j.window_end is distinct from (d ->> 'window_end')::timestamptz
        or j.reservation_in_id is distinct from (d ->> 'reservation_in_id')::uuid
        or j.status = 'cancelled') then
      update public.jobs set
        window_start = (d ->> 'window_start')::timestamptz, window_end = (d ->> 'window_end')::timestamptz,
        reservation_in_id = (d ->> 'reservation_in_id')::uuid,
        status = case when j.status = 'cancelled' then (case when j.assignee_person_id is null then 'unassigned' else 'scheduled' end) else j.status end
      where id = j.id;
      updated := updated + 1;
      if j.assignee_person_id is not null then
        moved := moved || jsonb_build_array(jsonb_build_object('job_id', j.id, 'person_id', j.assignee_person_id));
      end if;
    end if;
    j := null;
  end loop;

  -- Turnovers whose stay was cancelled or moved away: cancel (never delete).
  for j in select * from public.jobs
    where property_id = p_property and kind = 'turnover' and source = 'generated' and archived_at is null
      and status not in ('completed', 'cancelled')
      and window_start >= p_from::timestamptz - interval '1 day'
      and not exists (select 1 from jsonb_array_elements(desired) x where (x ->> 'reservation_out_id')::uuid = jobs.reservation_out_id)
  loop
    update public.jobs set status = 'cancelled' where id = j.id;
    cancelled := cancelled + 1;
    if j.assignee_person_id is not null then
      moved := moved || jsonb_build_array(jsonb_build_object('job_id', j.id, 'person_id', j.assignee_person_id, 'cancelled', true));
    end if;
  end loop;

  return jsonb_build_object('created', created, 'updated', updated, 'cancelled', cancelled, 'moved', moved);
end $$;

revoke all on function app.upsert_reservations(public.pms_system, jsonb), app.apply_turnovers(uuid, jsonb, date) from public, anon, authenticated;
grant execute on function app.upsert_reservations(public.pms_system, jsonb), app.apply_turnovers(uuid, jsonb, date) to service_role;

insert into public.settings (key, value, description, visible_to_all) values
  ('scheduling.open_window_hours', '72', 'When nobody arrives next, how many hours a turnover window stays open.', false),
  ('sync.interval_minutes', '5', 'How often bookings are checked for changes.', false),
  ('stub.ownerrez.overrides', '{}', 'Stub mode only: simulated changes to fake bookings, for demos.', false);
