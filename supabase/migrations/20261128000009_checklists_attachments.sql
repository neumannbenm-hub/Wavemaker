-- =============================================================================
-- Phase 1: checklists (with required photos) and private file attachments.
-- Photos go in a PRIVATE storage bucket and are shown with short-lived
-- signed links. Files are stored under <property_id>/... so storage access
-- follows the same property rules as everything else.
-- =============================================================================

create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  job_kind text not null check (job_kind in ('turnover', 'inspection', 'maintenance', 'winterization', 'seasonal', 'hk_room', 'other')),
  property_id uuid references public.properties (id), -- null = default for every property
  version integer not null default 1,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.checklist_templates');
create policy checklist_templates_select on public.checklist_templates for select to authenticated
  using (property_id is null or app.has_role(property_id));
create policy checklist_templates_insert on public.checklist_templates for insert to authenticated
  with check (app.is_owner() or (property_id is not null and app.has_role(property_id, app.manager_roles())));
create policy checklist_templates_update on public.checklist_templates for update to authenticated
  using (app.is_owner() or (property_id is not null and app.has_role(property_id, app.manager_roles())))
  with check (app.is_owner() or (property_id is not null and app.has_role(property_id, app.manager_roles())));

create table public.checklist_template_items (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.checklist_templates (id),
  position integer not null,
  section text not null default '',
  label text not null,
  item_type text not null default 'check' check (item_type in ('check', 'pass_fail', 'rating', 'text')),
  requires_photo boolean not null default false,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.checklist_template_items');
create policy checklist_template_items_select on public.checklist_template_items for select to authenticated
  using (exists (select 1 from public.checklist_templates t where t.id = template_id));
create policy checklist_template_items_insert on public.checklist_template_items for insert to authenticated
  with check (exists (select 1 from public.checklist_templates t where t.id = template_id
    and (app.is_owner() or (t.property_id is not null and app.has_role(t.property_id, app.manager_roles())))));
create policy checklist_template_items_update on public.checklist_template_items for update to authenticated
  using (exists (select 1 from public.checklist_templates t where t.id = template_id
    and (app.is_owner() or (t.property_id is not null and app.has_role(t.property_id, app.manager_roles())))));

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  bucket text not null default 'attachments',
  path text not null unique,
  property_id uuid not null references public.properties (id),
  entity_type text not null check (entity_type in ('checklist_run_item', 'item', 'job', 'property')),
  entity_id uuid not null,
  content_type text not null,
  size_bytes integer not null check (size_bytes between 1 and 26214400),
  uploaded_by uuid default app.current_person_id(),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index attachments_entity_idx on public.attachments (entity_type, entity_id);
select app.setup_table('public.attachments');
create policy attachments_select on public.attachments for select to authenticated
  using (app.has_role(property_id, app.manager_roles()) or uploaded_by = app.current_person_id());
create policy attachments_insert on public.attachments for insert to authenticated
  with check (app.has_role(property_id) and uploaded_by = app.current_person_id());

create table public.checklist_runs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references public.jobs (id),
  template_id uuid not null references public.checklist_templates (id),
  template_version integer not null,
  person_id uuid references public.people (id),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.checklist_runs');
revoke insert on public.checklist_runs from authenticated;
create policy checklist_runs_select on public.checklist_runs for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id));

create table public.checklist_run_items (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.checklist_runs (id),
  template_item_id uuid not null references public.checklist_template_items (id),
  checked boolean not null default false,
  value text,
  note text not null default '',
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (run_id, template_item_id)
);
select app.setup_table('public.checklist_run_items');
revoke insert, update on public.checklist_run_items from authenticated;
create policy checklist_run_items_select on public.checklist_run_items for select to authenticated
  using (exists (select 1 from public.checklist_runs r where r.id = run_id));

-- Start (or resume) the checklist for my job. Picks the property's template
-- for the job kind, or the default one.
create function public.start_checklist(p_job uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare j public.jobs; t public.checklist_templates; r_id uuid;
begin
  select * into j from public.jobs where id = p_job;
  if not found or (j.assignee_person_id is distinct from app.current_person_id() and not app.has_role(j.property_id, app.manager_roles())) then
    raise exception 'This job is not yours.' using errcode = '42501';
  end if;
  select id into r_id from public.checklist_runs where job_id = p_job;
  if found then return r_id; end if;
  select * into t from public.checklist_templates
    where job_kind = j.kind and archived_at is null and (property_id = j.property_id or property_id is null)
    order by property_id nulls last, version desc limit 1;
  if not found then return null; end if;
  insert into public.checklist_runs (job_id, template_id, template_version, person_id, is_sample)
    values (p_job, t.id, t.version, app.current_person_id(), j.is_sample) returning id into r_id;
  insert into public.checklist_run_items (run_id, template_item_id, is_sample)
    select r_id, i.id, j.is_sample from public.checklist_template_items i where i.template_id = t.id and i.archived_at is null;
  return r_id;
end $$;

create function public.set_checklist_item(p_run_item uuid, p_checked boolean, p_value text default null, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select jb.* into j from public.checklist_run_items ri
    join public.checklist_runs r on r.id = ri.run_id join public.jobs jb on jb.id = r.job_id
    where ri.id = p_run_item;
  if not found or j.assignee_person_id is distinct from app.current_person_id() then
    raise exception 'This checklist is not yours.' using errcode = '42501';
  end if;
  update public.checklist_run_items set checked = p_checked, value = p_value, note = coalesce(p_note, '') where id = p_run_item;
end $$;

-- Finishing a job: every required photo must be there and every item checked.
create function public.complete_job(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r_id uuid; missing integer;
begin
  select id into r_id from public.checklist_runs where job_id = p_job;
  if r_id is not null then
    select count(*) into missing
    from public.checklist_run_items ri join public.checklist_template_items ti on ti.id = ri.template_item_id
    where ri.run_id = r_id and (
      not ri.checked
      or (ti.requires_photo and not exists (
        select 1 from public.attachments a where a.entity_type = 'checklist_run_item' and a.entity_id = ri.id and a.archived_at is null))
    );
    if missing > 0 then
      raise exception '% checklist item(s) still need a check or a photo.', missing using errcode = 'P0007';
    end if;
    update public.checklist_runs set completed_at = now() where id = r_id;
  end if;
  perform public.job_check_out(p_job);
end $$;

revoke all on function public.start_checklist(uuid), public.set_checklist_item(uuid, boolean, text, text), public.complete_job(uuid) from public, anon;
grant execute on function public.start_checklist(uuid), public.set_checklist_item(uuid, boolean, text, text), public.complete_job(uuid) to authenticated;

-- Field staff report a problem on their job: creates a ticket linked to the job.
create function public.report_problem(p_job uuid, p_title text, p_body text, p_urgent boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare j public.jobs; v_item uuid;
begin
  select * into j from public.jobs where id = p_job;
  if not found or (j.assignee_person_id is distinct from app.current_person_id() and not app.has_role(j.property_id)) then
    raise exception 'You can only report problems on your jobs.' using errcode = '42501';
  end if;
  insert into public.items (type, title, body, priority, property_id, unit_id, created_by, source, is_sample)
    values ('ticket', p_title, coalesce(p_body, ''), case when p_urgent then 'urgent' else 'normal' end,
            j.property_id, j.unit_id, app.current_person_id(), 'field_report', j.is_sample)
    returning id into v_item;
  if j.item_id is null then update public.jobs set item_id = v_item where id = j.id; end if;
  return v_item;
end $$;
revoke all on function public.report_problem(uuid, text, text, boolean) from public, anon;
grant execute on function public.report_problem(uuid, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Private storage bucket for photos and files.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 26214400, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;

create policy attachments_bucket_read on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and app.has_role(((storage.foldername(name))[1])::uuid));
create policy attachments_bucket_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and app.has_role(((storage.foldername(name))[1])::uuid));

-- Default turnover checklist (configurable; not sample data).
with t as (
  insert into public.checklist_templates (name, job_kind) values ('Standard turnover', 'turnover') returning id
)
insert into public.checklist_template_items (template_id, position, section, label, requires_photo)
select t.id, x.pos, x.section, x.label, x.photo from t, (values
  (10, 'Arrival', 'Walk through and note any damage', false),
  (20, 'Bedrooms', 'All beds stripped and remade with fresh linens', false),
  (30, 'Bedrooms', 'Photo of each made bed', true),
  (40, 'Kitchen', 'Dishes clean and put away; dishwasher emptied', false),
  (50, 'Kitchen', 'Fridge cleared of guest food', false),
  (60, 'Bathrooms', 'Bathrooms cleaned and restocked', false),
  (70, 'Bathrooms', 'Photo of each bathroom', true),
  (80, 'Finish', 'Trash out; supplies restocked', false),
  (90, 'Finish', 'Photo of the main living area', true),
  (100, 'Finish', 'Thermostat set and all doors locked', false)
) as x(pos, section, label, photo);
