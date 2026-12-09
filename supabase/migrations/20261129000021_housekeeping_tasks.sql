-- =============================================================================
-- Phase 5b: automated housekeeping tasks (pilot: The Warren).
--   * hotel_settings: per-hotel defaults Ben can edit (stayover cadence, DND skip,
--     minutes or credits, shift hours, staff languages).
--   * hotel_task_rules: per-hotel rule switches (departure, stayover, arrival check,
--     room move, inspection after a clean, block → work order) with priority,
--     minutes override and task title.
--   * jobs get a task key (idempotency), task type, priority rank and skip reason.
--   * labor_standards get optional credits.
--   * Task ↔ room status: starting a room clean marks the room in progress,
--     finishing it marks it clean (and creates the inspection when that rule is on),
--     finishing the inspection marks it inspected.
-- =============================================================================

create table public.hotel_settings (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null unique references public.properties (id),
  stayover_every_days integer not null default 1 check (stayover_every_days between 0 and 14), -- 0 = only on request
  stayover_skip_dnd boolean not null default true,
  measure text not null default 'minutes' check (measure in ('minutes', 'credits')),
  shift_start time not null default '09:00',
  shift_end time not null default '17:00',
  languages text[] not null default '{en,es}',
  overload_tolerance_minutes integer not null default 30 check (overload_tolerance_minutes between 0 and 600),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hotel_settings_shift check (shift_end > shift_start)
);
select app.setup_table('public.hotel_settings');
create policy hotel_settings_select on public.hotel_settings for select to authenticated using (app.has_role(property_id));
create policy hotel_settings_insert on public.hotel_settings for insert to authenticated with check (app.has_role(property_id, array['owner', 'gm']::public.app_role[]));
create policy hotel_settings_update on public.hotel_settings for update to authenticated
  using (app.has_role(property_id, array['owner', 'gm']::public.app_role[])) with check (app.has_role(property_id, array['owner', 'gm']::public.app_role[]));

create table public.hotel_task_rules (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  event text not null check (event in ('departure', 'stayover', 'arrival', 'room_move', 'inspection', 'block')),
  enabled boolean not null default true,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  minutes_override integer check (minutes_override is null or minutes_override between 1 and 600),
  title text check (title is null or length(btrim(title)) between 1 and 120),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, event)
);
select app.setup_table('public.hotel_task_rules');
create policy hotel_task_rules_select on public.hotel_task_rules for select to authenticated using (app.has_role(property_id));
create policy hotel_task_rules_insert on public.hotel_task_rules for insert to authenticated with check (app.has_role(property_id, array['owner', 'gm']::public.app_role[]));
create policy hotel_task_rules_update on public.hotel_task_rules for update to authenticated
  using (app.has_role(property_id, array['owner', 'gm']::public.app_role[])) with check (app.has_role(property_id, array['owner', 'gm']::public.app_role[]));

-- Hotel GMs can also keep their own hotel's cleaning standards (Owner keeps the general ones).
alter table public.labor_standards add column credits numeric(5, 2) check (credits is null or credits between 0 and 100);
create policy labor_standards_insert_gm on public.labor_standards for insert to authenticated
  with check (property_id is not null and app.has_role(property_id, array['gm']::public.app_role[]));
create policy labor_standards_update_gm on public.labor_standards for update to authenticated
  using (property_id is not null and app.has_role(property_id, array['gm']::public.app_role[]))
  with check (property_id is not null and app.has_role(property_id, array['gm']::public.app_role[]));

alter table public.jobs
  add column task_key text,
  add column task_type text check (task_type is null or task_type in ('departure', 'stayover', 'arrival', 'room_move', 'inspection')),
  add column priority_rank integer,
  add column skip_reason text;
create unique index jobs_task_key_unique on public.jobs (property_id, task_key) where task_key is not null and archived_at is null;

-- Make the generated room tasks for one hotel and a set of days match `desired`
-- ([{key, type, unit_id, window_start, window_end, minutes, rank, title}]).
-- Completed, in-progress and skipped tasks are never changed; inspections created
-- after a clean are left alone. Idempotent: the same input changes nothing twice.
create function app.apply_hk_tasks(p_property uuid, p_days date[], desired jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d jsonb; j public.jobs; created integer := 0; updated integer := 0; cancelled integer := 0;
  cat_clean uuid := (select id from public.work_categories where slug = 'cleaning' and archived_at is null);
  cat_inspect uuid := (select id from public.work_categories where slug = 'inspection' and archived_at is null);
  tz text := (select timezone from public.properties where id = p_property);
  sample boolean := coalesce((select is_sample from public.properties where id = p_property), false);
begin
  for d in select x from jsonb_array_elements(desired) x loop
    select * into j from public.jobs where property_id = p_property and task_key = d ->> 'key' and archived_at is null;
    if j.id is null then
      insert into public.jobs (kind, task_type, task_key, title, property_id, unit_id, category_id, window_start, window_end,
          estimated_minutes, priority_rank, source, status, is_sample)
      values (case when d ->> 'type' = 'arrival' then 'inspection' else 'hk_room' end, d ->> 'type', d ->> 'key', d ->> 'title',
          p_property, (d ->> 'unit_id')::uuid, case when d ->> 'type' = 'arrival' then cat_inspect else cat_clean end,
          (d ->> 'window_start')::timestamptz, (d ->> 'window_end')::timestamptz, (d ->> 'minutes')::integer,
          (d ->> 'rank')::integer, 'generated', 'unassigned', sample);
      created := created + 1;
    elsif j.status in ('unassigned', 'scheduled', 'accepted') or (j.status = 'cancelled' and j.skip_reason is null) then
      if j.window_start is distinct from (d ->> 'window_start')::timestamptz or j.window_end is distinct from (d ->> 'window_end')::timestamptz
         or j.estimated_minutes is distinct from (d ->> 'minutes')::integer or j.priority_rank is distinct from (d ->> 'rank')::integer
         or j.unit_id is distinct from (d ->> 'unit_id')::uuid or j.title is distinct from d ->> 'title' or j.status = 'cancelled' then
        update public.jobs set window_start = (d ->> 'window_start')::timestamptz, window_end = (d ->> 'window_end')::timestamptz,
          estimated_minutes = (d ->> 'minutes')::integer, priority_rank = (d ->> 'rank')::integer, unit_id = (d ->> 'unit_id')::uuid,
          title = d ->> 'title',
          status = case when j.status = 'cancelled' then (case when j.assignee_person_id is null then 'unassigned' else 'scheduled' end) else j.status end
        where id = j.id;
        updated := updated + 1;
      end if;
    end if;
    j := null;
  end loop;

  -- Generated tasks for these days that are no longer wanted (cancelled stay, moved room…): cancel, never delete.
  for j in select * from public.jobs
    where property_id = p_property and source = 'generated' and task_key is not null and archived_at is null
      and task_type in ('departure', 'stayover', 'arrival', 'room_move')
      and status in ('unassigned', 'scheduled', 'accepted')
      and (window_start at time zone tz)::date = any (p_days)
      and not exists (select 1 from jsonb_array_elements(desired) x where x ->> 'key' = jobs.task_key)
  loop
    update public.jobs set status = 'cancelled' where id = j.id;
    cancelled := cancelled + 1;
  end loop;
  return jsonb_build_object('created', created, 'updated', updated, 'cancelled', cancelled);
end $$;
revoke all on function app.apply_hk_tasks(uuid, date[], jsonb) from public, anon, authenticated;
grant execute on function app.apply_hk_tasks(uuid, date[], jsonb) to service_role;

-- Task progress moves the room's status, and a finished clean can trigger its inspection.
create function app.hk_job_status_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  room public.units; inspect_on boolean; ins_title text; ins_minutes integer; tz text;
begin
  if new.unit_id is null or new.status is not distinct from old.status then return new; end if;
  select * into room from public.units where id = new.unit_id;
  if room.id is null or room.hk_status in ('out_of_order', 'out_of_service') then return new; end if;

  if new.kind = 'hk_room' and new.status = 'in_progress' and room.hk_status <> 'in_progress' then
    update public.units set hk_status = 'in_progress', hk_status_at = now(), hk_status_by = new.assignee_person_id where id = room.id;
    insert into public.room_status_history (unit_id, property_id, from_status, to_status, note, source, changed_by, is_sample)
      values (room.id, room.property_id, room.hk_status, 'in_progress', coalesce(new.title, 'Cleaning started'), 'rule', new.assignee_person_id, room.is_sample);
  elsif new.kind = 'hk_room' and new.status = 'completed' then
    update public.units set hk_status = 'clean', hk_status_at = now(), hk_status_by = new.assignee_person_id where id = room.id;
    insert into public.room_status_history (unit_id, property_id, from_status, to_status, note, source, changed_by, is_sample)
      values (room.id, room.property_id, room.hk_status, 'clean', coalesce(new.title, 'Cleaned'), 'rule', new.assignee_person_id, room.is_sample);
    select coalesce(r.enabled, true), r.title, r.minutes_override into inspect_on, ins_title, ins_minutes
      from (select 1) one left join public.hotel_task_rules r on r.property_id = new.property_id and r.event = 'inspection' and r.archived_at is null;
    if coalesce(inspect_on, true) and new.task_key is not null then
      tz := (select timezone from public.properties where id = new.property_id);
      insert into public.jobs (kind, task_type, task_key, title, property_id, unit_id, category_id, window_start, window_end,
          estimated_minutes, priority_rank, source, status, is_sample)
      values ('inspection', 'inspection', new.task_key || ':inspect', coalesce(ins_title, 'Inspect room ' || room.name), new.property_id, room.id,
          (select id from public.work_categories where slug = 'inspection' and archived_at is null),
          now(), greatest(now() + interval '1 hour', coalesce(new.window_end, now() + interval '1 hour')),
          coalesce(ins_minutes, 10), new.priority_rank, 'generated', 'unassigned', new.is_sample)
      on conflict (property_id, task_key) where task_key is not null and archived_at is null do nothing;
    end if;
  elsif new.kind = 'inspection' and new.task_type = 'inspection' and new.status = 'completed' and room.hk_status = 'clean' then
    update public.units set hk_status = 'inspected', hk_status_at = now(), hk_status_by = new.assignee_person_id where id = room.id;
    insert into public.room_status_history (unit_id, property_id, from_status, to_status, note, source, changed_by, is_sample)
      values (room.id, room.property_id, room.hk_status, 'inspected', 'Inspection passed', 'rule', new.assignee_person_id, room.is_sample);
  end if;
  return new;
end $$;
create trigger jobs_hk_status_change after update of status on public.jobs
  for each row execute function app.hk_job_status_change();

-- Skip a room task (guest declined service, or Do Not Disturb). Anyone working at the hotel.
create function public.skip_hk_task(p_job uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job and archived_at is null;
  if not found or j.kind not in ('hk_room') then raise exception 'Room task not found.' using errcode = 'P0002'; end if;
  if not (app.has_role(j.property_id, app.manager_roles()) or j.assignee_person_id = app.current_person_id()) then
    raise exception 'Only the assigned attendant or a supervisor can skip this.' using errcode = '42501';
  end if;
  if j.status not in ('unassigned', 'scheduled', 'accepted') then raise exception 'This task already started.' using errcode = 'P0001'; end if;
  if p_reason not in ('guest_declined', 'dnd', 'not_needed') then raise exception 'Unknown reason.' using errcode = '22023'; end if;
  update public.jobs set status = 'cancelled', skip_reason = p_reason where id = p_job;
end $$;
revoke all on function public.skip_hk_task(uuid, text) from public, anon;
grant execute on function public.skip_hk_task(uuid, text) to authenticated;

-- Live assignment board.
alter publication supabase_realtime add table public.jobs;

-- Automatic room tasks run only for hotels where they're switched on (the pilot first).
alter table public.hotel_settings add column tasks_enabled boolean not null default false;
