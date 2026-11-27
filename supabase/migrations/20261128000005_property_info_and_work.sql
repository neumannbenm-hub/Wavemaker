-- =============================================================================
-- Phase 1a: property information, units, items, jobs, and the encrypted
-- access-codes store.
--
-- Plain-language summary:
--   * properties get the "Cheat Sheet" basics as real fields.
--   * property_sections hold the rest of each information page (Cleaning,
--     Amenities, Pool, ...). Each section is visible to field staff or to
--     managers only.
--   * Access codes (hard rule 3, changed 2026-11-27) live ONLY in
--     property_access_codes, with the code itself encrypted in Supabase
--     Vault. Codes are revealed through reveal_access_code(), which checks
--     who may see it and logs every reveal.
--   * units: a rental has one ("Whole home"); a hotel has one per room.
--   * items and jobs are the shared work records (tickets, tasks, turnovers).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Property basics (Cheat Sheet fields). All optional; the property page shows
-- a "missing information" checklist for blanks.
-- ---------------------------------------------------------------------------
alter table public.properties
  add column aliases text[] not null default '{}',
  add column bedrooms integer check (bedrooms between 0 and 100),
  add column bathrooms numeric(4, 1) check (bathrooms between 0 and 100),
  add column beds_summary text,
  add column max_occupancy integer check (max_occupancy between 0 and 1000),
  add column floors integer check (floors between 0 and 200),
  add column square_feet integer check (square_feet between 0 and 1000000),
  add column year_built integer check (year_built between 1700 and 2200),
  add column parking text,
  add column has_pool boolean,
  add column has_hot_tub boolean,
  add column pets text,
  add column trash_day text,
  add column min_max_nights text,
  add column airbnb_url text,
  add column vrbo_url text,
  add column direct_booking_url text,
  add column photos_url text,
  add column turnover_minutes integer check (turnover_minutes between 0 and 1440),
  add column notion_page_id text unique;

-- GMs may edit their properties' information; only the Owner adds or archives.
drop policy properties_update on public.properties;
create policy properties_update on public.properties for update to authenticated
  using (app.has_role(id, array['owner', 'gm']::public.app_role[]))
  with check (app.has_role(id, array['owner', 'gm']::public.app_role[]));

create function app.only_owner_archives_property() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.status is distinct from old.status or new.archived_at is distinct from old.archived_at)
     and auth.uid() is not null and not app.is_owner() then
    raise exception 'Only the Owner can archive a property.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger properties_only_owner_archives before update on public.properties
  for each row execute function app.only_owner_archives_property();

-- Role groups used by the policies below.
create function app.manager_roles() returns public.app_role[]
language sql immutable set search_path = '' as $$ select array['owner', 'gm', 'hk_lead']::public.app_role[] $$;
create function app.field_roles() returns public.app_role[]
language sql immutable set search_path = '' as $$
  select array['cleaner', 'maintenance', 'contractor', 'hotel_staff']::public.app_role[]
$$;
grant execute on function app.manager_roles(), app.field_roles() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Units
-- ---------------------------------------------------------------------------
create table public.units (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  name text not null check (length(name) between 1 and 100),
  room_type text,
  floor text,
  pms_unit_id text,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, name)
);
select app.setup_table('public.units');
create policy units_select on public.units for select to authenticated using (app.has_role(property_id));
create policy units_insert on public.units for insert to authenticated
  with check (app.has_role(property_id, array['owner', 'gm']::public.app_role[]));
create policy units_update on public.units for update to authenticated
  using (app.has_role(property_id, array['owner', 'gm']::public.app_role[]))
  with check (app.has_role(property_id, array['owner', 'gm']::public.app_role[]));

-- Every rental gets its single unit automatically.
create function app.create_rental_unit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.business_unit = 'rental' then
    insert into public.units (property_id, name, is_sample) values (new.id, 'Whole home', new.is_sample);
  end if;
  return new;
end $$;
create trigger properties_create_rental_unit after insert on public.properties
  for each row execute function app.create_rental_unit();

-- ---------------------------------------------------------------------------
-- Information page sections
-- ---------------------------------------------------------------------------
create table public.property_sections (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  section_key text not null check (section_key ~ '^[a-z0-9_]+$'),
  title text not null,
  position integer not null default 100,
  audience text not null default 'field' check (audience in ('field', 'managers')),
  -- label/value rows, e.g. [{"label": "First aid kit", "value": "Bathroom closet"}]
  fields jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array'),
  body_md text not null default '',
  source text not null default 'manual' check (source in ('manual', 'notion', 'template')),
  source_ref text,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, section_key)
);
select app.setup_table('public.property_sections');
create policy property_sections_select on public.property_sections for select to authenticated
  using (
    app.has_role(property_id, app.manager_roles())
    or (audience = 'field' and app.has_role(property_id, app.field_roles()))
  );
create policy property_sections_insert on public.property_sections for insert to authenticated
  with check (app.has_role(property_id, array['owner', 'gm']::public.app_role[]));
create policy property_sections_update on public.property_sections for update to authenticated
  using (app.has_role(property_id, array['owner', 'gm']::public.app_role[]))
  with check (app.has_role(property_id, array['owner', 'gm']::public.app_role[]));

-- The standard sections every new property starts with (mirrors the Notion
-- Property DNA layout, minus owner/financial sections which stay in Notion).
create table public.section_templates (
  id uuid primary key default gen_random_uuid(),
  section_key text not null unique check (section_key ~ '^[a-z0-9_]+$'),
  title text not null,
  position integer not null,
  audience text not null default 'field' check (audience in ('field', 'managers')),
  default_fields jsonb not null default '[]'::jsonb,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.section_templates');
create policy section_templates_select on public.section_templates for select to authenticated using (true);
create policy section_templates_insert on public.section_templates for insert to authenticated with check (app.is_owner());
create policy section_templates_update on public.section_templates for update to authenticated
  using (app.is_owner()) with check (app.is_owner());

insert into public.section_templates (section_key, title, position, audience, default_fields) values
  ('emergency', 'Emergency', 10, 'field',
   '[{"label":"Police","value":""},{"label":"Fire","value":""},{"label":"Medical / EMS","value":""},{"label":"Nearest urgent care","value":""},{"label":"First aid kit","value":""},{"label":"Fire extinguishers","value":""},{"label":"Electrical shutoff","value":""},{"label":"Water main shutoff","value":""},{"label":"Gas shutoff","value":""}]'),
  ('property_information', 'Property Information', 20, 'managers', '[]'),
  ('security', 'Security', 30, 'managers', '[]'),
  ('welcome_book', 'Welcome Book', 40, 'field', '[]'),
  ('guest_policies', 'Guest-Facing Policies', 50, 'field', '[]'),
  ('cleaning', 'Cleaning', 60, 'field', '[]'),
  ('maintenance', 'Maintenance & Property Improvement', 70, 'field', '[]'),
  ('utilities', 'Utilities, Internet & Landscaping', 80, 'field', '[]'),
  ('amenities', 'Amenities', 90, 'field', '[]'),
  ('pool', 'Pool', 100, 'field', '[]'),
  ('hot_tub', 'Hot Tub', 110, 'field', '[]'),
  ('appliances', 'Major Appliances', 120, 'field', '[]');

-- ---------------------------------------------------------------------------
-- Items: tasks, tickets, work orders, ... (one shared kind of record)
-- ---------------------------------------------------------------------------
create table public.items (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('task', 'ticket', 'loop', 'claim', 'capital', 'supply_request', 'work_order')),
  title text not null check (length(title) between 1 and 300),
  body text not null default '',
  status text not null default 'open' check (status in ('open', 'in_progress', 'waiting', 'done', 'cancelled')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  property_id uuid references public.properties (id),
  unit_id uuid references public.units (id),
  owner_person_id uuid references public.people (id),
  created_by uuid references public.people (id) default app.current_person_id(),
  due_at timestamptz,
  parent_id uuid references public.items (id),
  source text not null default 'manual',
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index items_property_idx on public.items (property_id) where archived_at is null;
select app.setup_table('public.items');
create policy items_select on public.items for select to authenticated
  using (
    app.is_owner()
    or (property_id is not null and app.has_role(property_id, app.manager_roles()))
    or created_by = app.current_person_id()
    or owner_person_id = app.current_person_id()
  );
create policy items_insert on public.items for insert to authenticated
  with check (
    app.is_owner()
    or (property_id is not null and app.has_role(property_id))
  );
create policy items_update on public.items for update to authenticated
  using (app.is_owner() or (property_id is not null and app.has_role(property_id, app.manager_roles()))
         or owner_person_id = app.current_person_id())
  with check (app.is_owner() or (property_id is not null and app.has_role(property_id, app.manager_roles()))
         or owner_person_id = app.current_person_id());

-- ---------------------------------------------------------------------------
-- Jobs (schedulable work)
-- ---------------------------------------------------------------------------
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('turnover', 'inspection', 'maintenance', 'winterization', 'seasonal', 'hk_room', 'other')),
  title text not null default '',
  property_id uuid not null references public.properties (id),
  unit_id uuid references public.units (id),
  window_start timestamptz not null,
  window_end timestamptz not null,
  estimated_minutes integer not null default 0 check (estimated_minutes between 0 and 10080),
  scheduled_start timestamptz,
  assignee_person_id uuid references public.people (id),
  status text not null default 'unassigned'
    check (status in ('unassigned', 'scheduled', 'accepted', 'in_progress', 'completed', 'needs_attention', 'cancelled')),
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  reservation_out_id uuid,
  reservation_in_id uuid,
  item_id uuid references public.items (id),
  pay_amount numeric(10, 2),
  required_skills text[] not null default '{}',
  window_too_short boolean generated always as
    (extract(epoch from (window_end - window_start)) / 60 < estimated_minutes) stored,
  source text not null default 'manual' check (source in ('manual', 'generated', 'turno', 'bulk')),
  notes text not null default '',
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint jobs_window_order check (window_end > window_start)
);
create index jobs_property_window_idx on public.jobs (property_id, window_start);
create index jobs_assignee_window_idx on public.jobs (assignee_person_id, window_start) where archived_at is null;
select app.setup_table('public.jobs');

create policy jobs_select on public.jobs for select to authenticated
  using (
    app.has_role(property_id, array['owner', 'gm', 'hk_lead', 'hotel_staff']::public.app_role[])
    or (assignee_person_id = app.current_person_id() and app.mfa_ok())
  );
create policy jobs_insert on public.jobs for insert to authenticated
  with check (app.has_role(property_id, app.manager_roles()));
create policy jobs_update on public.jobs for update to authenticated
  using (app.has_role(property_id, app.manager_roles()))
  with check (app.has_role(property_id, app.manager_roles()));

-- Field staff change only their own job's progress, through these functions.
create function public.job_check_in(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.jobs set checked_in_at = coalesce(checked_in_at, now()), status = 'in_progress'
  where id = p_job and assignee_person_id = app.current_person_id()
    and status in ('scheduled', 'accepted', 'in_progress') and archived_at is null;
  if not found then raise exception 'This job is not assigned to you or cannot be started.' using errcode = '42501'; end if;
end $$;

create function public.job_check_out(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.jobs set checked_out_at = now(), status = 'completed'
  where id = p_job and assignee_person_id = app.current_person_id()
    and status = 'in_progress' and archived_at is null;
  if not found then raise exception 'Check in before checking out.' using errcode = '42501'; end if;
end $$;

create function public.job_accept(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.jobs set status = 'accepted'
  where id = p_job and assignee_person_id = app.current_person_id() and status = 'scheduled';
  if not found then raise exception 'This job cannot be accepted.' using errcode = '42501'; end if;
end $$;
revoke all on function public.job_check_in(uuid), public.job_check_out(uuid), public.job_accept(uuid) from public, anon;
grant execute on function public.job_check_in(uuid), public.job_check_out(uuid), public.job_accept(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Access codes (hard rule 3). The code value is ONLY in Vault.
-- ---------------------------------------------------------------------------
create table public.property_access_codes (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  kind text not null check (kind in (
    'guest_door', 'admin', 'lockbox', 'keybox', 'garage', 'gate', 'backup_key', 'closet', 'smart_lock', 'other')),
  label text not null check (length(label) between 1 and 120),
  location text not null default '',
  vault_secret_id uuid not null unique,
  set_by uuid,
  rotated_at timestamptz,
  source text not null default 'manual' check (source in ('manual', 'notion')),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index property_access_codes_property_idx on public.property_access_codes (property_id) where archived_at is null;
select app.setup_table('public.property_access_codes');
-- Rows are written only through set_access_code(); metadata (never the value) is readable
-- by anyone who could reveal it, so they know a code exists.
revoke insert, update on public.property_access_codes from authenticated;

create table public.access_code_reveals (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.property_access_codes (id),
  property_id uuid not null references public.properties (id),
  person_id uuid references public.people (id),
  agent_run_id uuid,
  revealed_at timestamptz not null default now(),
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index access_code_reveals_code_idx on public.access_code_reveals (code_id, revealed_at desc);
select app.setup_table('public.access_code_reveals');
revoke insert, update on public.access_code_reveals from authenticated;
create policy access_code_reveals_select on public.access_code_reveals for select to authenticated
  using (app.is_owner() or app.has_role(property_id, array['gm']::public.app_role[]));

-- Who may reveal codes at a property (Ben, 2026-11-27):
--   Owner and GMs anytime; cleaners, maintenance, contractors and housekeeping
--   leads only when they have a job there today or tomorrow (property's time zone).
create function app.can_reveal_codes(p_property uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_role(p_property, array['owner', 'gm']::public.app_role[])
    or (
      app.has_role(p_property, array['hk_lead', 'cleaner', 'maintenance', 'contractor']::public.app_role[])
      and exists (
        select 1
        from public.jobs j
        join public.properties p on p.id = j.property_id
        where j.property_id = p_property
          and j.assignee_person_id = app.current_person_id()
          and j.archived_at is null
          and j.status not in ('cancelled', 'completed')
          and (j.window_start at time zone p.timezone)::date
              between (now() at time zone p.timezone)::date and (now() at time zone p.timezone)::date + 1
      )
    )
$$;
grant execute on function app.can_reveal_codes(uuid) to authenticated, service_role;

create policy property_access_codes_select on public.property_access_codes for select to authenticated
  using (app.can_reveal_codes(property_id));

create function public.set_access_code(
  p_property uuid, p_kind text, p_label text, p_code text, p_location text default '', p_code_id uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  rec public.property_access_codes;
  vid uuid;
begin
  if not app.has_role(p_property, array['owner', 'gm']::public.app_role[]) then
    raise exception 'Only the Owner or a GM for this property can set access codes.' using errcode = '42501';
  end if;
  if p_code is null or length(btrim(p_code)) = 0 or length(p_code) > 200 then
    raise exception 'Enter the code (up to 200 characters).' using errcode = '22023';
  end if;
  if p_code_id is not null then
    select * into rec from public.property_access_codes
      where id = p_code_id and property_id = p_property and archived_at is null;
    if not found then raise exception 'Code not found.' using errcode = 'P0002'; end if;
    perform vault.update_secret(rec.vault_secret_id, p_code);
    update public.property_access_codes
      set kind = p_kind, label = p_label, location = coalesce(p_location, ''), rotated_at = now(), set_by = app.current_person_id()
      where id = rec.id;
    return rec.id;
  end if;
  vid := vault.create_secret(p_code, 'access-code:' || p_property || ':' || gen_random_uuid(), 'Property access code');
  insert into public.property_access_codes (property_id, kind, label, location, vault_secret_id, set_by)
    values (p_property, p_kind, p_label, coalesce(p_location, ''), vid, app.current_person_id())
    returning * into rec;
  return rec.id;
end $$;

create function public.reveal_access_code(p_code_id uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  rec public.property_access_codes;
  val text;
begin
  select * into rec from public.property_access_codes where id = p_code_id and archived_at is null;
  if not found or not app.can_reveal_codes(rec.property_id) then
    raise exception 'You can''t see this code right now.' using errcode = '42501';
  end if;
  select decrypted_secret into val from vault.decrypted_secrets where id = rec.vault_secret_id;
  insert into public.access_code_reveals (code_id, property_id, person_id, agent_run_id, is_sample)
    values (rec.id, rec.property_id, app.current_person_id(),
            nullif(current_setting('app.agent_run_id', true), '')::uuid, rec.is_sample);
  return val;
end $$;

create function public.archive_access_code(p_code_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare rec public.property_access_codes;
begin
  select * into rec from public.property_access_codes where id = p_code_id;
  if not found or not app.has_role(rec.property_id, array['owner', 'gm']::public.app_role[]) then
    raise exception 'Only the Owner or a GM for this property can remove codes.' using errcode = '42501';
  end if;
  update public.property_access_codes set archived_at = now(), archived_by = app.current_person_id() where id = rec.id;
end $$;

revoke all on function public.set_access_code(uuid, text, text, text, text, uuid),
  public.reveal_access_code(uuid), public.archive_access_code(uuid) from public, anon;
grant execute on function public.set_access_code(uuid, text, text, text, text, uuid),
  public.reveal_access_code(uuid), public.archive_access_code(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Move the Phase 0 closet-code column into the encrypted store.
-- ---------------------------------------------------------------------------
do $$
declare r record; vid uuid;
begin
  for r in select * from public.property_access_info where cleaner_closet_code is not null loop
    vid := vault.create_secret(r.cleaner_closet_code, 'access-code:' || r.property_id || ':' || gen_random_uuid(), 'Property access code');
    insert into public.property_access_codes (property_id, kind, label, location, vault_secret_id, source, is_sample)
      values (r.property_id, 'closet', 'Cleaner closet', coalesce(r.cleaner_closet_location, ''), vid, 'manual', r.is_sample);
  end loop;
end $$;

drop trigger property_access_info_no_access_codes on public.property_access_info;
alter table public.property_access_info drop column cleaner_closet_code;
create trigger property_access_info_no_access_codes before insert or update on public.property_access_info
  for each row execute function app.reject_access_codes('wifi_password');

-- Wifi follows the field-staff visibility of the property page.
drop policy property_access_info_select on public.property_access_info;
create policy property_access_info_select on public.property_access_info for select to authenticated
  using (app.has_role(property_id));
