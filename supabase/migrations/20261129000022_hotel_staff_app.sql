-- =============================================================================
-- Phase 5c: the hotel staff web app (phones).
--   * Checklists per hotel, room type and task type (checkout / stayover /
--     inspection), with translations (label_i18n / section_i18n) and reference photos.
--   * time_entries: start / pause / finish per room (times stamped by the phone,
--     so work done offline keeps its real times; no GPS).
--   * Offline sync: each queued action has an id; replays are answered from
--     field_sync_ops instead of being applied twice.
--   * lost_found_items, and problems reported in a hotel become work orders.
-- =============================================================================

alter table public.checklist_templates
  add column room_type text,
  add column task_type text check (task_type is null or task_type in ('departure', 'stayover', 'arrival', 'room_move', 'inspection'));
alter table public.checklist_template_items
  add column label_i18n jsonb not null default '{}'::jsonb,
  add column section_i18n jsonb not null default '{}'::jsonb,
  add column reference_path text;

-- Pick the most specific checklist: this hotel > any; this task type > any; this room type > any.
create or replace function public.start_checklist(p_job uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare j public.jobs; t public.checklist_templates; r_id uuid; v_room_type text;
begin
  select * into j from public.jobs where id = p_job;
  if not found or (j.assignee_person_id is distinct from app.current_person_id() and not app.has_role(j.property_id, app.manager_roles())) then
    raise exception 'This job is not yours.' using errcode = '42501';
  end if;
  select id into r_id from public.checklist_runs where job_id = p_job;
  if found then return r_id; end if;
  select room_type into v_room_type from public.units where id = j.unit_id;
  select * into t from public.checklist_templates
    where job_kind = j.kind and archived_at is null and (property_id = j.property_id or property_id is null)
      and (task_type is null or task_type = j.task_type) and (room_type is null or room_type = v_room_type)
    order by (property_id is not null) desc, (task_type is not null) desc, (room_type is not null) desc, version desc limit 1;
  if not found then return null; end if;
  insert into public.checklist_runs (job_id, template_id, template_version, person_id, is_sample)
    values (p_job, t.id, t.version, app.current_person_id(), j.is_sample) returning id into r_id;
  insert into public.checklist_run_items (run_id, template_item_id, is_sample)
    select r_id, i.id, j.is_sample from public.checklist_template_items i where i.template_id = t.id and i.archived_at is null;
  return r_id;
end $$;

-- ---------------------------------------------------------------- time on task
create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id),
  person_id uuid not null references public.people (id),
  property_id uuid not null references public.properties (id),
  started_at timestamptz not null,
  ended_at timestamptz,
  source text not null default 'app' check (source in ('app', 'offline')),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint time_entries_order check (ended_at is null or ended_at >= started_at)
);
create index time_entries_job_idx on public.time_entries (job_id);
create unique index time_entries_one_open on public.time_entries (job_id, person_id) where ended_at is null and archived_at is null;
select app.setup_table('public.time_entries');
create policy time_entries_select on public.time_entries for select to authenticated
  using (person_id = app.current_person_id() or app.has_role(property_id, app.manager_roles()));
revoke insert, update on public.time_entries from authenticated;

-- A phone's timestamp is used when it's believable (work done offline in the last two days); otherwise now.
create function app.clamp_time(p_at timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select case when p_at is null or p_at > now() + interval '5 minutes' or p_at < now() - interval '48 hours' then now() else p_at end
$$;

create function public.hk_start(p_job uuid, p_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare j public.jobs; t timestamptz := app.clamp_time(p_at);
begin
  select * into j from public.jobs where id = p_job and archived_at is null for update;
  if not found or j.assignee_person_id is distinct from app.current_person_id() then
    raise exception 'This room isn''t assigned to you any more.' using errcode = '42501';
  end if;
  if j.status not in ('scheduled', 'accepted', 'in_progress') then
    raise exception 'This room task is % and can''t be started.', replace(j.status, '_', ' ') using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.time_entries where job_id = p_job and person_id = j.assignee_person_id and ended_at is null and archived_at is null) then
    insert into public.time_entries (job_id, person_id, property_id, started_at, source, is_sample)
      values (p_job, j.assignee_person_id, j.property_id, t, case when p_at is null then 'app' else 'offline' end, j.is_sample);
  end if;
  if j.status <> 'in_progress' then
    update public.jobs set status = 'in_progress', checked_in_at = coalesce(checked_in_at, t) where id = p_job;
  end if;
end $$;

create function public.hk_pause(p_job uuid, p_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job and archived_at is null;
  if not found or j.assignee_person_id is distinct from app.current_person_id() then
    raise exception 'This room isn''t assigned to you any more.' using errcode = '42501';
  end if;
  update public.time_entries set ended_at = greatest(started_at, app.clamp_time(p_at))
    where job_id = p_job and person_id = j.assignee_person_id and ended_at is null and archived_at is null;
end $$;

-- Finish: every checklist item ticked and every required photo there, then close the time and complete.
create function public.hk_finish(p_job uuid, p_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare j public.jobs; t timestamptz := app.clamp_time(p_at); r_id uuid; missing integer;
begin
  select * into j from public.jobs where id = p_job and archived_at is null for update;
  if not found or j.assignee_person_id is distinct from app.current_person_id() then
    raise exception 'This room isn''t assigned to you any more.' using errcode = '42501';
  end if;
  if j.status = 'completed' then return; end if;
  if j.status <> 'in_progress' then raise exception 'Start the room before finishing it.' using errcode = 'P0001'; end if;
  select id into r_id from public.checklist_runs where job_id = p_job;
  if r_id is not null then
    select count(*) into missing from public.checklist_run_items ri join public.checklist_template_items ti on ti.id = ri.template_item_id
      where ri.run_id = r_id and (not ri.checked or (ti.requires_photo and not exists (
        select 1 from public.attachments a where a.entity_type = 'checklist_run_item' and a.entity_id = ri.id and a.archived_at is null)));
    if missing > 0 then raise exception '% checklist item(s) still need a check or a photo.', missing using errcode = 'P0007'; end if;
    update public.checklist_runs set completed_at = t where id = r_id;
  end if;
  update public.time_entries set ended_at = greatest(started_at, t)
    where job_id = p_job and person_id = j.assignee_person_id and ended_at is null and archived_at is null;
  update public.jobs set status = 'completed', checked_out_at = t where id = p_job;
end $$;

-- Minutes actually worked on a job (all start–pause segments).
create function public.job_minutes_worked(p_job uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(round(sum(extract(epoch from (coalesce(ended_at, now()) - started_at)) / 60))::int, 0)
  from public.time_entries where job_id = p_job and archived_at is null
$$;

-- Offline replays: one row per queued action id.
create table public.field_sync_ops (
  id uuid primary key default gen_random_uuid(),
  op_id text not null unique,
  person_id uuid not null references public.people (id),
  op_type text not null,
  job_id uuid,
  ok boolean not null,
  message text not null default '',
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid
);
select app.setup_table('public.field_sync_ops');
create policy field_sync_ops_select on public.field_sync_ops for select to authenticated using (person_id = app.current_person_id() or app.is_owner());
create policy field_sync_ops_insert on public.field_sync_ops for insert to authenticated with check (person_id = app.current_person_id());

-- ---------------------------------------------------------------- problems in hotels → work orders
create or replace function public.report_problem(p_job uuid, p_title text, p_body text, p_urgent boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare j public.jobs; v_item uuid; hotel boolean; room text;
begin
  select * into j from public.jobs where id = p_job;
  if not found or (j.assignee_person_id is distinct from app.current_person_id() and not app.has_role(j.property_id)) then
    raise exception 'You can only report problems on your jobs.' using errcode = '42501';
  end if;
  select business_unit = 'hotel' into hotel from public.properties where id = j.property_id;
  select name into room from public.units where id = j.unit_id;
  insert into public.items (type, title, body, priority, property_id, unit_id, category_id, created_by, source, is_sample)
    values (case when hotel then 'work_order' else 'ticket' end,
            case when hotel and room is not null then 'Room ' || room || ': ' || p_title else p_title end,
            coalesce(p_body, ''), case when p_urgent then 'urgent' else 'normal' end,
            j.property_id, j.unit_id, case when hotel then (select id from public.work_categories where slug = 'maintenance' and archived_at is null) end,
            app.current_person_id(), 'field_report', j.is_sample)
    returning id into v_item;
  if j.item_id is null then update public.jobs set item_id = v_item where id = j.id; end if;
  return v_item;
end $$;

-- ---------------------------------------------------------------- lost and found
alter table public.attachments drop constraint attachments_entity_type_check;
alter table public.attachments add constraint attachments_entity_type_check
  check (entity_type in ('checklist_run_item', 'item', 'job', 'property', 'claim', 'lost_found', 'checklist_template_item'));

create table public.lost_found_items (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  unit_id uuid references public.units (id),
  job_id uuid references public.jobs (id),
  description text not null check (length(btrim(description)) between 1 and 500),
  found_at timestamptz not null default now(),
  found_by uuid references public.people (id) default app.current_person_id(),
  storage_spot text,
  status text not null default 'logged' check (status in ('logged', 'matched', 'returned', 'disposed')),
  matched_reservation_id uuid references public.reservations (id),
  notes text not null default '',
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index lost_found_property_idx on public.lost_found_items (property_id, found_at desc);
select app.setup_table('public.lost_found_items');
create policy lost_found_select on public.lost_found_items for select to authenticated
  using (app.has_role(property_id, app.manager_roles()) or found_by = app.current_person_id());
create policy lost_found_insert on public.lost_found_items for insert to authenticated
  with check (app.has_role(property_id) and found_by = app.current_person_id() and status = 'logged');
create policy lost_found_update on public.lost_found_items for update to authenticated
  using (app.has_role(property_id, app.manager_roles())) with check (app.has_role(property_id, app.manager_roles()));

revoke all on function public.hk_start(uuid, timestamptz), public.hk_pause(uuid, timestamptz), public.hk_finish(uuid, timestamptz), public.job_minutes_worked(uuid) from public, anon;
grant execute on function public.hk_start(uuid, timestamptz), public.hk_pause(uuid, timestamptz), public.hk_finish(uuid, timestamptz), public.job_minutes_worked(uuid) to authenticated;

-- ---------------------------------------------------------------- default hotel checklists (English + Spanish; editable per hotel)
with t as (
  insert into public.checklist_templates (name, job_kind, task_type) values ('Hotel room: checkout clean', 'hk_room', 'departure') returning id
)
insert into public.checklist_template_items (template_id, position, section, section_i18n, label, label_i18n, requires_photo)
select t.id, x.pos, x.sec, jsonb_build_object('es', x.sec_es), x.label, jsonb_build_object('es', x.label_es), x.photo from t, (values
  (10, 'Bathroom', 'Baño', 'Toilet, shower and sink cleaned and disinfected', 'Inodoro, ducha y lavabo limpios y desinfectados', false),
  (20, 'Bathroom', 'Baño', 'Fresh towels set out', 'Toallas limpias colocadas', false),
  (30, 'Bedroom', 'Habitación', 'Bed stripped and made with fresh linens', 'Cama deshecha y hecha con sábanas limpias', false),
  (40, 'Bedroom', 'Habitación', 'Photo of the made bed', 'Foto de la cama hecha', true),
  (50, 'Bedroom', 'Habitación', 'Floors vacuumed, trash emptied', 'Pisos aspirados, basura vaciada', false),
  (60, 'Bedroom', 'Habitación', 'Amenities restocked', 'Amenidades repuestas', false),
  (70, 'Before you leave', 'Antes de salir', 'Checked for left-behind items', 'Revisado si hay objetos olvidados', false),
  (80, 'Before you leave', 'Antes de salir', 'Photo of the room from the door', 'Foto de la habitación desde la puerta', true)
) as x(pos, sec, sec_es, label, label_es, photo);

with t as (
  insert into public.checklist_templates (name, job_kind, task_type) values ('Hotel room: stayover service', 'hk_room', 'stayover') returning id
)
insert into public.checklist_template_items (template_id, position, section, section_i18n, label, label_i18n, requires_photo)
select t.id, x.pos, '', '{}'::jsonb, x.label, jsonb_build_object('es', x.label_es), false from t, (values
  (10, 'Bed made', 'Cama hecha'),
  (20, 'Towels on the floor replaced', 'Toallas del piso cambiadas'),
  (30, 'Bathroom tidied', 'Baño ordenado'),
  (40, 'Trash emptied', 'Basura vaciada'),
  (50, 'Amenities restocked', 'Amenidades repuestas')
) as x(pos, label, label_es);

with t as (
  insert into public.checklist_templates (name, job_kind, task_type) values ('Hotel room: inspection', 'inspection', 'inspection') returning id
)
insert into public.checklist_template_items (template_id, position, section, section_i18n, label, label_i18n, requires_photo)
select t.id, x.pos, '', '{}'::jsonb, x.label, jsonb_build_object('es', x.label_es), x.photo from t, (values
  (10, 'Bathroom spotless', 'Baño impecable', false),
  (20, 'Bed made correctly', 'Cama bien hecha', false),
  (30, 'Floors clean', 'Pisos limpios', false),
  (40, 'Amenities complete', 'Amenidades completas', false),
  (50, 'Photo of the room', 'Foto de la habitación', true)
) as x(pos, label, label_es, photo);
