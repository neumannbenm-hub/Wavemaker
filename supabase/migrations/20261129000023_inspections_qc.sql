-- =============================================================================
-- Phase 5d: inspections and quality control (pilot: The Warren).
--   * Inspection checklist items carry a weight, a "critical" flag and what a
--     failure does (re-clean, work order, or just a note).
--   * Each finished inspection is scored (0–100, weighted); it passes at the
--     hotel's pass mark unless a critical item failed. The result is stored in
--     `inspections` with the failed items.
--   * A failed room goes back to dirty and gets a re-clean task with exactly the
--     failed items, assigned to whoever cleaned it; "work order" items open one.
--   * Spot checks: per hotel, inspect a share of cleans; arrivals today and
--     re-cleans are always inspected (settings).
--   * Checklist versions: a checklist that has been used is never edited in
--     place; "new version" copies it, and past runs keep their own version.
-- =============================================================================

alter table public.checklist_template_items
  add column weight numeric(4, 1) not null default 1 check (weight between 0 and 100),
  add column critical boolean not null default false,
  add column on_fail text not null default 'reclean' check (on_fail in ('reclean', 'work_order', 'note'));

alter table public.hotel_settings
  add column inspection_pass_score numeric(4, 1) not null default 90 check (inspection_pass_score between 0 and 100),
  add column inspection_rate integer not null default 100 check (inspection_rate between 0 and 100),
  add column inspect_arrivals boolean not null default true;

alter table public.jobs drop constraint jobs_task_type_check;
alter table public.jobs add constraint jobs_task_type_check
  check (task_type is null or task_type in ('departure', 'stayover', 'arrival', 'room_move', 'inspection', 'reclean'));
alter table public.jobs add column parent_job_id uuid references public.jobs (id);

alter table public.checklist_templates drop constraint checklist_templates_task_type_check;
alter table public.checklist_templates add constraint checklist_templates_task_type_check
  check (task_type is null or task_type in ('departure', 'stayover', 'arrival', 'room_move', 'inspection', 'reclean'));

create table public.inspections (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references public.jobs (id),
  cleaned_job_id uuid references public.jobs (id),
  property_id uuid not null references public.properties (id),
  unit_id uuid references public.units (id),
  room_type text,
  inspector_id uuid references public.people (id),
  attendant_id uuid references public.people (id),
  template_id uuid references public.checklist_templates (id),
  template_version integer,
  score numeric(5, 1) not null,
  pass_score numeric(4, 1) not null,
  passed boolean not null,
  critical_failed boolean not null default false,
  failed_items jsonb not null default '[]'::jsonb,
  reclean_job_id uuid references public.jobs (id),
  work_order_ids uuid[] not null default '{}',
  inspected_at timestamptz not null default now(),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index inspections_property_idx on public.inspections (property_id, inspected_at desc);
select app.setup_table('public.inspections');
create policy inspections_select on public.inspections for select to authenticated
  using (app.has_role(property_id, app.manager_roles()) or attendant_id = app.current_person_id() or inspector_id = app.current_person_id());
revoke insert, update on public.inspections from authenticated;

-- Score one finished inspection job and act on the result. Returns the inspection id.
create function app.score_inspection(p_job uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  j public.jobs; parent public.jobs; room public.units; run public.checklist_runs; hs public.hotel_settings;
  total numeric := 0; got numeric := 0; v_score numeric; v_pass numeric; crit boolean := false; ok boolean;
  failed jsonb := '[]'::jsonb; reclean_id uuid; wo uuid; wos uuid[] := '{}'; f record; v_id uuid; n integer;
begin
  select * into j from public.jobs where id = p_job;
  select * into parent from public.jobs where id = j.parent_job_id;
  select * into room from public.units where id = j.unit_id;
  select * into run from public.checklist_runs where job_id = p_job;
  select * into hs from public.hotel_settings where property_id = j.property_id;
  v_pass := coalesce(hs.inspection_pass_score, 90);

  for f in
    select ti.id as template_item_id, ti.label, ti.weight, ti.critical, ti.on_fail, coalesce(ri.value, 'pass') as result
    from public.checklist_run_items ri join public.checklist_template_items ti on ti.id = ri.template_item_id
    where ri.run_id = run.id
  loop
    total := total + f.weight;
    if f.result = 'fail' then
      failed := failed || jsonb_build_array(jsonb_build_object('template_item_id', f.template_item_id, 'label', f.label, 'weight', f.weight, 'critical', f.critical, 'on_fail', f.on_fail));
      if f.critical then crit := true; end if;
    else
      got := got + f.weight;
    end if;
  end loop;
  v_score := case when total = 0 then 100 else round(got * 100 / total, 1) end;
  ok := v_score >= v_pass and not crit;

  if ok then
    if room.hk_status = 'clean' then
      update public.units set hk_status = 'inspected', hk_status_at = now(), hk_status_by = j.assignee_person_id where id = room.id;
      insert into public.room_status_history (unit_id, property_id, from_status, to_status, note, source, changed_by, is_sample)
        values (room.id, room.property_id, 'clean', 'inspected', 'Inspection passed (' || v_score || ')', 'rule', j.assignee_person_id, room.is_sample);
    end if;
  else
    -- Failed: back to dirty, and a re-clean of exactly the failed items for whoever cleaned it.
    update public.units set hk_status = 'dirty', hk_status_at = now(), hk_status_by = j.assignee_person_id where id = room.id and hk_status not in ('out_of_order', 'out_of_service');
    insert into public.room_status_history (unit_id, property_id, from_status, to_status, note, source, changed_by, is_sample)
      values (room.id, room.property_id, room.hk_status, 'dirty', 'Inspection failed (' || v_score || ')', 'rule', j.assignee_person_id, room.is_sample);
    if exists (select 1 from jsonb_array_elements(failed) x where x ->> 'on_fail' = 'reclean') or crit then
      select count(*) + 1 into n from public.jobs where parent_job_id = coalesce(parent.id, j.id) and task_type = 'reclean';
      insert into public.jobs (kind, task_type, task_key, title, property_id, unit_id, category_id, window_start, window_end, estimated_minutes,
          priority_rank, assignee_person_id, status, source, parent_job_id, notes, is_sample)
      values ('hk_room', 'reclean', coalesce(parent.task_key, j.task_key) || ':reclean:' || n, 'Re-clean · room ' || room.name, j.property_id, room.id,
          (select id from public.work_categories where slug = 'cleaning' and archived_at is null), now(), now() + interval '2 hours',
          greatest(10, coalesce(parent.estimated_minutes, 30) / 2), coalesce(parent.priority_rank, j.priority_rank),
          parent.assignee_person_id, case when parent.assignee_person_id is null then 'unassigned' else 'scheduled' end, 'generated', coalesce(parent.id, j.id),
          'Failed: ' || (select string_agg(x ->> 'label', '; ') from jsonb_array_elements(failed) x where x ->> 'on_fail' <> 'work_order'), j.is_sample)
      returning id into reclean_id;
      -- Its checklist is the failed items, so the attendant re-checks exactly those.
      with r as (
        insert into public.checklist_runs (job_id, template_id, template_version, person_id, is_sample)
        values (reclean_id, run.template_id, run.template_version, parent.assignee_person_id, j.is_sample) returning id
      )
      insert into public.checklist_run_items (run_id, template_item_id, is_sample)
      select r.id, (x ->> 'template_item_id')::uuid, j.is_sample from r, jsonb_array_elements(failed) x where x ->> 'on_fail' <> 'work_order';
    end if;
    for f in select x ->> 'label' as label from jsonb_array_elements(failed) x where x ->> 'on_fail' = 'work_order' loop
      insert into public.items (type, title, body, priority, property_id, unit_id, category_id, source, is_sample)
        values ('work_order', 'Room ' || room.name || ': ' || f.label, 'Found failing at inspection.', 'normal', j.property_id, room.id,
                (select id from public.work_categories where slug = 'maintenance' and archived_at is null), 'inspection', j.is_sample)
        returning id into wo;
      wos := wos || wo;
    end loop;
  end if;

  insert into public.inspections (job_id, cleaned_job_id, property_id, unit_id, room_type, inspector_id, attendant_id, template_id, template_version,
      score, pass_score, passed, critical_failed, failed_items, reclean_job_id, work_order_ids, inspected_at, is_sample)
  values (j.id, parent.id, j.property_id, room.id, room.room_type, j.assignee_person_id, parent.assignee_person_id, run.template_id, run.template_version,
      v_score, v_pass, ok, crit, failed, reclean_id, wos, coalesce(j.checked_out_at, now()), j.is_sample)
  on conflict (job_id) do nothing
  returning id into v_id;
  return v_id;
end $$;

-- Task progress moves the room's status; a finished clean may trigger an inspection
-- (spot-check rate; arrivals today and re-cleans always); a finished inspection is scored.
create or replace function app.hk_job_status_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  room public.units; inspect_on boolean; ins_title text; ins_minutes integer; hs public.hotel_settings; should boolean;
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
    select * into hs from public.hotel_settings where property_id = new.property_id;
    should := new.task_type = 'reclean'
      or (coalesce(hs.inspect_arrivals, true) and coalesce(new.priority_rank, 9999) < 2000)
      or random() * 100 < coalesce(hs.inspection_rate, 100);
    if coalesce(inspect_on, true) and should and new.task_key is not null then
      insert into public.jobs (kind, task_type, task_key, title, property_id, unit_id, category_id, window_start, window_end,
          estimated_minutes, priority_rank, source, status, parent_job_id, is_sample)
      values ('inspection', 'inspection', new.task_key || ':inspect', coalesce(ins_title, 'Inspect room ' || room.name), new.property_id, room.id,
          (select id from public.work_categories where slug = 'inspection' and archived_at is null),
          now(), greatest(now() + interval '1 hour', coalesce(new.window_end, now() + interval '1 hour')),
          coalesce(ins_minutes, 10), new.priority_rank, 'generated', 'unassigned', new.id, new.is_sample)
      on conflict (property_id, task_key) where task_key is not null and archived_at is null do nothing;
    end if;
  elsif new.kind = 'inspection' and new.task_type = 'inspection' and new.status = 'completed' then
    perform app.score_inspection(new.id);
  end if;
  return new;
end $$;

-- A supervisor takes an inspection (assigns it to themselves) to do it on their phone.
create function public.take_inspection(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job and archived_at is null for update;
  if not found or j.task_type <> 'inspection' then raise exception 'Inspection not found.' using errcode = 'P0002'; end if;
  if not app.has_role(j.property_id, app.manager_roles()) then raise exception 'Only supervisors inspect rooms.' using errcode = '42501'; end if;
  if j.status not in ('unassigned', 'scheduled', 'accepted') then raise exception 'This inspection already started.' using errcode = 'P0001'; end if;
  update public.jobs set assignee_person_id = app.current_person_id(), status = 'scheduled' where id = p_job;
end $$;

-- A new version of a checklist that has been used: copy it (version + 1) and retire the old one.
create function public.new_checklist_version(p_template uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t public.checklist_templates; v_id uuid;
begin
  select * into t from public.checklist_templates where id = p_template and archived_at is null;
  if not found then raise exception 'Checklist not found.' using errcode = 'P0002'; end if;
  if not (app.is_owner() or (t.property_id is not null and app.has_role(t.property_id, app.manager_roles()))) then
    raise exception 'Only the Owner or this hotel''s managers can change this checklist.' using errcode = '42501';
  end if;
  insert into public.checklist_templates (name, job_kind, property_id, version, room_type, task_type, is_sample)
    values (t.name, t.job_kind, t.property_id, t.version + 1, t.room_type, t.task_type, t.is_sample) returning id into v_id;
  insert into public.checklist_template_items (template_id, position, section, section_i18n, label, label_i18n, item_type, requires_photo, reference_path, weight, critical, on_fail, is_sample)
    select v_id, position, section, section_i18n, label, label_i18n, item_type, requires_photo, reference_path, weight, critical, on_fail, is_sample
    from public.checklist_template_items where template_id = t.id and archived_at is null;
  update public.checklist_templates set archived_at = now(), archived_by = app.current_person_id() where id = t.id;
  return v_id;
end $$;

-- Items of a checklist version that has been used can't be edited (history stays exactly as inspected).
create function app.freeze_used_checklist() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.checklist_runs where template_id = coalesce(new.template_id, old.template_id))
     and (tg_op = 'INSERT' or new.label is distinct from old.label or new.weight is distinct from old.weight or new.critical is distinct from old.critical
          or new.on_fail is distinct from old.on_fail or new.requires_photo is distinct from old.requires_photo or new.archived_at is distinct from old.archived_at) then
    raise exception 'This checklist version is in use. Start a new version to change it.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger checklist_items_frozen_when_used before insert or update on public.checklist_template_items
  for each row execute function app.freeze_used_checklist();

revoke all on function public.take_inspection(uuid), public.new_checklist_version(uuid) from public, anon;
grant execute on function public.take_inspection(uuid), public.new_checklist_version(uuid) to authenticated;

-- Default inspection checklist: weights, a critical item, and one that opens a work order.
update public.checklist_template_items i set weight = case i.label when 'Bathroom spotless' then 3 when 'Bed made correctly' then 2 else 1 end,
  critical = (i.label = 'Bathroom spotless')
from public.checklist_templates t where t.id = i.template_id and t.name = 'Hotel room: inspection' and t.property_id is null;
insert into public.checklist_template_items (template_id, position, section, section_i18n, label, label_i18n, requires_photo, weight, on_fail)
select id, 60, '', '{}'::jsonb, 'Fixtures and lights working', '{"es": "Accesorios y luces funcionando"}'::jsonb, false, 1, 'work_order'
from public.checklist_templates where name = 'Hotel room: inspection' and property_id is null;
