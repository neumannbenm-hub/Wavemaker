-- =============================================================================
-- Recurring work: one place for every repeating job (Ben, 2026-12-04).
--   The maintenance schedules (maintenance_plans) now cover three kinds:
--   * maintenance: planned upkeep, each due date makes a work order (as before).
--   * deep_clean:  a deep clean, each due date makes a cleaning job. At a hotel
--                  it can rotate through the rooms: "3 rooms every week", picking
--                  the rooms that went longest without one (vacant ones first).
--                  Blank rooms-per-run means every room (or the chosen room).
--   * job:         any other repeating job (landscaping, pool, test smoke
--                  alarms, restock welcome baskets…) in a chosen work category.
--   A cleaning job is placed on the first day from the due date (up to 13 days
--   later) with no guest staying that night; if there's none it stays on the due
--   date with a note to pick a time. Hotel jobs go in the shift; others start at
--   10:00. Each due date makes its jobs only once (task_key).
--   Deep cleans are hotel room tasks (task_type 'deep_clean') at hotels, so they
--   appear on My rooms, use a deep-clean checklist, set the room clean and can be
--   inspected like any clean. The cleaning planner never touches them.
-- =============================================================================

alter table public.maintenance_plans
  add column work_type text not null default 'maintenance' check (work_type in ('maintenance', 'deep_clean', 'job')),
  add column category_id uuid references public.work_categories (id),
  add column rooms_per_run integer check (rooms_per_run is null or rooms_per_run between 1 and 500);

alter table public.jobs drop constraint jobs_task_type_check;
alter table public.jobs add constraint jobs_task_type_check
  check (task_type is null or task_type in ('departure', 'stayover', 'arrival', 'room_move', 'inspection', 'reclean', 'deep_clean'));
alter table public.checklist_templates drop constraint checklist_templates_task_type_check;
alter table public.checklist_templates add constraint checklist_templates_task_type_check
  check (task_type is null or task_type in ('departure', 'stayover', 'arrival', 'room_move', 'inspection', 'reclean', 'deep_clean'));
alter table public.jobs drop constraint jobs_source_check;
alter table public.jobs add constraint jobs_source_check check (source in ('manual', 'generated', 'turno', 'bulk', 'recurring'));
alter table public.jobs add column plan_id uuid references public.maintenance_plans (id);
create index jobs_plan_idx on public.jobs (plan_id) where plan_id is not null;
create index jobs_deep_clean_idx on public.jobs (unit_id, checked_out_at) where task_type = 'deep_clean' and status = 'completed';

-- Is anyone staying in this unit on the night of p_day?
create function app.unit_occupied(p_unit uuid, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reservations r where r.unit_id = p_unit and r.archived_at is null
                   and r.status in ('booked', 'tentative', 'blocked') and r.check_in <= p_day and r.check_out > p_day)
$$;

-- Make the cleaning or other jobs for one due date of a plan. Returns how many were made.
create function app.make_plan_jobs(pl public.maintenance_plans, p_due date) returns integer
language plpgsql security definer set search_path = '' as $$
declare prop public.properties; hs public.hotel_settings; is_hotel boolean; units uuid[]; u uuid; d date; made integer := 0; v_id uuid;
  v_kind text; v_task text; v_cat uuid; mins integer; start_at timestamptz; note text; tz text; room text; picked integer;
begin
  -- Each due date makes its jobs once (a rotation would otherwise pick the next rooms).
  if exists (select 1 from public.jobs where plan_id = pl.id and task_key like 'plan:' || pl.id || ':' || p_due || ':%') then return 0; end if;
  select * into prop from public.properties where id = pl.property_id;
  tz := coalesce(prop.timezone, 'America/New_York');
  is_hotel := prop.business_unit = 'hotel';
  select * into hs from public.hotel_settings where property_id = pl.property_id;

  if pl.work_type = 'deep_clean' then
    v_cat := (select id from public.work_categories where slug = 'cleaning' and archived_at is null limit 1);
    v_kind := case when is_hotel then 'hk_room' else 'other' end;
    v_task := 'deep_clean';
  else
    v_cat := coalesce(pl.category_id, (select id from public.work_categories where slug = 'other' and archived_at is null limit 1));
    v_kind := coalesce(app.kind_for_category(v_cat), 'other');
    v_task := null;
  end if;
  mins := coalesce(pl.estimated_minutes, (select default_minutes from public.work_categories where id = v_cat), 120);

  -- Which rooms or units.
  if pl.unit_id is not null then
    units := array[pl.unit_id];
  elsif pl.work_type = 'deep_clean' and is_hotel then
    -- Rotation: rooms not already waiting for a deep clean and not out of order, vacant on the due date first,
    -- then the longest since their last deep clean (never first).
    select array_agg(id) into units from (
      select x.id from public.units x
      where x.property_id = pl.property_id and x.archived_at is null and x.hk_status not in ('out_of_order', 'out_of_service')
        and not exists (select 1 from public.jobs j where j.unit_id = x.id and j.task_type = 'deep_clean' and j.archived_at is null
                          and j.status in ('unassigned', 'scheduled', 'accepted', 'in_progress'))
      order by app.unit_occupied(x.id, p_due),
               (select max(j.checked_out_at) from public.jobs j where j.unit_id = x.id and j.task_type = 'deep_clean' and j.status = 'completed') nulls first,
               x.sort nulls last, x.name
      limit coalesce(pl.rooms_per_run, 100000)
    ) s;
  else
    -- A rental (one unit) or the whole property.
    select case when count(*) = 1 then array_agg(id) else array[null::uuid] end into units
      from public.units where property_id = pl.property_id and archived_at is null;
  end if;
  if units is null then return 0; end if;

  picked := 0;
  foreach u in array units loop
    -- The first day from the due date with nobody staying that night (cleaning only; other jobs stay on the due date).
    d := p_due; note := '';
    if u is not null and pl.work_type = 'deep_clean' then
      select min(g)::date into d from generate_series(p_due, p_due + 13, interval '1 day') g where not app.unit_occupied(u, g::date);
      if d is null then d := p_due; note := 'Guests are booked every day around the due date. Pick a time with the front desk.'; end if;
    end if;
    start_at := (d + case when is_hotel then coalesce(hs.shift_start, time '09:00') else time '10:00' end) at time zone tz;
    select name into room from public.units where id = u;
    insert into public.jobs (kind, task_type, task_key, title, property_id, unit_id, category_id, window_start, window_end, estimated_minutes,
        assignee_person_id, status, source, notes, plan_id, is_sample)
    values (v_kind, v_task, 'plan:' || pl.id || ':' || p_due || ':' || coalesce(u::text, 'all'),
        left(pl.title || case when room is null then '' when room ~ '^\d' then ' · room ' || room else ' · ' || room end, 300),
        pl.property_id, u, v_cat, start_at, start_at + make_interval(mins => mins), mins,
        pl.assignee_person_id, case when pl.assignee_person_id is null then 'unassigned' else 'scheduled' end, 'recurring',
        left(btrim(pl.body || case when note = '' then '' else E'\n' || note end), 4000), pl.id, pl.is_sample)
    on conflict (property_id, task_key) where task_key is not null and archived_at is null do nothing
    returning id into v_id;
    if v_id is not null then made := made + 1; end if;
    v_id := null;
  end loop;
  return made;
end $$;
revoke all on function app.make_plan_jobs(public.maintenance_plans, date) from public, anon, authenticated;

-- The morning run (and "make them now"): maintenance plans make work orders, the others make jobs.
create or replace function app.generate_maintenance(p_today date default current_date, p_property uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare pl public.maintenance_plans; made integer := 0; v_id uuid; step interval; nxt date; tz text; room_name text; asset_name text;
begin
  for pl in
    select * from public.maintenance_plans
    where active and archived_at is null and next_due_on - lead_days <= p_today and (p_property is null or property_id = p_property)
    for update
  loop
    if pl.work_type = 'maintenance' then
      select timezone into tz from public.properties where id = pl.property_id;
      select name into room_name from public.units where id = pl.unit_id;
      select name into asset_name from public.assets where id = pl.asset_id;
      insert into public.items (type, title, body, priority, property_id, unit_id, asset_id, owner_person_id, vendor_id, category_id,
          due_at, pm_plan_id, pm_due_on, blocks_room, source, is_sample)
      values ('work_order', left(pl.title || coalesce(' · room ' || room_name, '') || coalesce(' · ' || asset_name, ''), 300), pl.body, pl.priority,
          pl.property_id, pl.unit_id, pl.asset_id, pl.assignee_person_id, pl.vendor_id,
          (select id from public.work_categories where slug = 'maintenance' and archived_at is null),
          (pl.next_due_on + time '12:00') at time zone coalesce(tz, 'America/New_York'), pl.id, pl.next_due_on, pl.blocks_room, 'maintenance_plan', pl.is_sample)
      on conflict (pm_plan_id, pm_due_on) where pm_plan_id is not null and archived_at is null do nothing
      returning id into v_id;
      if v_id is not null then made := made + 1; end if;
      v_id := null;
    else
      made := made + app.make_plan_jobs(pl, pl.next_due_on);
    end if;
    step := ('1 ' || pl.every_unit)::interval * pl.every_count;
    nxt := (pl.next_due_on + step)::date;
    while nxt < p_today loop nxt := (nxt + step)::date; end loop;
    update public.maintenance_plans set next_due_on = nxt, last_generated_on = p_today where id = pl.id;
  end loop;
  return made;
end $$;

-- Default deep-clean checklists (English + Spanish; editable per hotel, like the others).
with t as (
  insert into public.checklist_templates (name, job_kind, task_type) values ('Hotel room: deep clean', 'hk_room', 'deep_clean') returning id
)
insert into public.checklist_template_items (template_id, position, section, section_i18n, label, label_i18n, requires_photo)
select t.id, x.pos, x.sec, jsonb_build_object('es', x.sec_es), x.label, jsonb_build_object('es', x.label_es), x.photo from t, (values
  (10, 'Bedroom', 'Habitación', 'Move furniture and vacuum underneath', 'Mover muebles y aspirar debajo', false),
  (20, 'Bedroom', 'Habitación', 'Mattress flipped or rotated, pads and pillows checked', 'Colchón volteado o girado, protectores y almohadas revisados', false),
  (30, 'Bedroom', 'Habitación', 'Curtains, headboard and lamps dusted', 'Cortinas, cabecera y lámparas sin polvo', false),
  (40, 'Bedroom', 'Habitación', 'Vents, baseboards and light switches wiped', 'Rejillas, zócalos e interruptores limpios', false),
  (50, 'Bathroom', 'Baño', 'Grout and caulk scrubbed', 'Juntas y silicona tallados', false),
  (60, 'Bathroom', 'Baño', 'Exhaust fan cleaned', 'Extractor limpio', false),
  (70, 'Before you leave', 'Antes de salir', 'Photo of the room from the door', 'Foto de la habitación desde la puerta', true)
) as x(pos, sec, sec_es, label, label_es, photo);

with t as (
  insert into public.checklist_templates (name, job_kind, task_type) values ('Home: deep clean', 'other', 'deep_clean') returning id
)
insert into public.checklist_template_items (template_id, position, section, label, requires_photo)
select t.id, x.pos, x.sec, x.label, x.photo from t, (values
  (10, 'Kitchen', 'Inside oven, fridge and microwave cleaned', false),
  (20, 'Kitchen', 'Cabinets wiped inside and out', false),
  (30, 'Bedrooms', 'Furniture moved and vacuumed underneath', false),
  (40, 'Bedrooms', 'Mattresses rotated, pads checked', false),
  (50, 'Bathrooms', 'Grout and caulk scrubbed, fans cleaned', false),
  (60, 'Whole home', 'Baseboards, vents, blinds and light fixtures dusted', false),
  (70, 'Whole home', 'Photos of each room', true)
) as x(pos, sec, label, photo);
