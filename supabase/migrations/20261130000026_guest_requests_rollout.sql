-- =============================================================================
-- Phase 5g: guest requests, and getting a hotel live.
--   * guest_request_types: what guests ask for, who handles it (housekeeping,
--     maintenance or the front desk) and how soon it's due. General defaults
--     (English and Spanish) plus each hotel's own; all editable.
--   * guest_requests: one per ask, on a room. Logging routes it: housekeeping
--     asks go to the attendant who has that room today; maintenance asks open a
--     work order on the room (closing the work order closes the request).
--     No guest names are stored here; request text is untrusted and stored as data.
--   * rollout_steps: the go-live checklist steps a person confirms by hand.
--   * hotel_settings.go_live_on: the day the hotel starts using the app for real.
-- Nothing here messages a guest (hard rule 2).
-- =============================================================================

create table public.guest_request_types (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties (id),
  name text not null check (length(btrim(name)) between 1 and 80),
  name_i18n jsonb not null default '{}'::jsonb,
  routes_to text not null check (routes_to in ('housekeeping', 'maintenance', 'front_desk')),
  due_minutes integer not null check (due_minutes between 1 and 1440),
  sort integer not null default 100,
  active boolean not null default true,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.guest_request_types');
create policy guest_request_types_select on public.guest_request_types for select to authenticated
  using (property_id is null or app.has_role(property_id));
create policy guest_request_types_insert on public.guest_request_types for insert to authenticated
  with check (property_id is not null and app.has_role(property_id, app.manager_roles()));
create policy guest_request_types_update on public.guest_request_types for update to authenticated
  using ((property_id is null and app.is_owner()) or (property_id is not null and app.has_role(property_id, app.manager_roles())))
  with check ((property_id is null and app.is_owner()) or (property_id is not null and app.has_role(property_id, app.manager_roles())));

insert into public.guest_request_types (name, name_i18n, routes_to, due_minutes, sort) values
  ('Extra towels', '{"es": "Toallas extra"}', 'housekeeping', 20, 10),
  ('Extra pillows or blanket', '{"es": "Almohadas o manta extra"}', 'housekeeping', 20, 20),
  ('Toiletries', '{"es": "Artículos de aseo"}', 'housekeeping', 20, 30),
  ('Crib or rollaway bed', '{"es": "Cuna o cama plegable"}', 'housekeeping', 30, 40),
  ('Room too hot or cold', '{"es": "Habitación muy caliente o fría"}', 'maintenance', 30, 50),
  ('Something broken', '{"es": "Algo roto"}', 'maintenance', 60, 60),
  ('Late checkout', '{"es": "Salida tardía"}', 'front_desk', 30, 70),
  ('Other', '{"es": "Otro"}', 'front_desk', 60, 80);

create table public.guest_requests (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  unit_id uuid not null references public.units (id),
  type_id uuid not null references public.guest_request_types (id),
  routes_to text not null check (routes_to in ('housekeeping', 'maintenance', 'front_desk')),
  details text not null default '' check (length(details) <= 1000),
  source text not null default 'front_desk' check (source in ('phone', 'front_desk', 'in_person', 'staff', 'message')),
  priority text not null default 'normal' check (priority in ('normal', 'urgent')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'done', 'cancelled')),
  assignee_person_id uuid references public.people (id),
  due_at timestamptz not null,
  started_at timestamptz,
  done_at timestamptz,
  done_by uuid references public.people (id),
  work_order_id uuid references public.items (id),
  created_by uuid references public.people (id) default app.current_person_id(),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index guest_requests_open_idx on public.guest_requests (property_id, due_at) where status in ('open', 'in_progress') and archived_at is null;
select app.setup_table('public.guest_requests');
create policy guest_requests_select on public.guest_requests for select to authenticated using (app.has_role(property_id));
-- Logged and changed through the functions below.
revoke insert, update on public.guest_requests from authenticated;

-- Log a request on a room and route it. Anyone working at the hotel can log one.
create function public.log_guest_request(p_unit uuid, p_type uuid, p_details text default '', p_source text default 'front_desk', p_urgent boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare u public.units; t public.guest_request_types; who uuid; wo uuid; v_id uuid; tz text; prefix text;
begin
  select * into u from public.units where id = p_unit and archived_at is null;
  if not found then raise exception 'Room not found.' using errcode = 'P0002'; end if;
  if not app.has_role(u.property_id) then raise exception 'You don''t work at this hotel.' using errcode = '42501'; end if;
  select * into t from public.guest_request_types where id = p_type and archived_at is null and active and (property_id is null or property_id = u.property_id);
  if not found then raise exception 'Pick a request type.' using errcode = '22023'; end if;
  if length(coalesce(p_details, '')) > 1000 then raise exception 'Keep the details under 1000 characters.' using errcode = '22023'; end if;
  select timezone into tz from public.properties where id = u.property_id;
  prefix := case when u.name ~ '^\d' then 'Room ' || u.name else u.name end;
  if t.routes_to = 'housekeeping' then
    -- Whoever has this room today.
    select j.assignee_person_id into who from public.jobs j
      where j.unit_id = u.id and j.kind = 'hk_room' and j.assignee_person_id is not null and j.archived_at is null and j.status <> 'cancelled'
        and (j.window_start at time zone coalesce(tz, 'America/New_York'))::date = (now() at time zone coalesce(tz, 'America/New_York'))::date
      order by (j.status in ('completed')) , j.window_start desc limit 1;
  elsif t.routes_to = 'maintenance' then
    insert into public.items (type, title, body, priority, property_id, unit_id, category_id, source, is_sample)
      values ('work_order', left(prefix || ': ' || t.name || coalesce(nullif(': ' || btrim(p_details), ': '), ''), 300), coalesce(p_details, ''),
              case when p_urgent then 'urgent' else 'high' end, u.property_id, u.id,
              (select id from public.work_categories where slug = 'maintenance' and archived_at is null), 'guest_request', u.is_sample)
      returning id into wo;
  end if;
  insert into public.guest_requests (property_id, unit_id, type_id, routes_to, details, source, priority, assignee_person_id, due_at, work_order_id, is_sample)
    values (u.property_id, u.id, t.id, t.routes_to, coalesce(p_details, ''), coalesce(p_source, 'front_desk'), case when p_urgent then 'urgent' else 'normal' end,
            who, now() + make_interval(mins => case when p_urgent then least(t.due_minutes, 15) else t.due_minutes end), wo, u.is_sample)
    returning id into v_id;
  return v_id;
end $$;

-- Start, finish or cancel a request: its assignee or a manager (or, unassigned, anyone at the hotel can take it).
create function public.set_guest_request_status(p_request uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.guest_requests; me uuid := app.current_person_id();
begin
  select * into r from public.guest_requests where id = p_request and archived_at is null for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if p_status not in ('in_progress', 'done', 'cancelled', 'open') then raise exception 'Unknown status.' using errcode = '22023'; end if;
  if not (app.has_role(r.property_id, app.manager_roles()) or r.assignee_person_id = me or (r.assignee_person_id is null and app.has_role(r.property_id))) then
    raise exception 'This request is someone else''s.' using errcode = '42501';
  end if;
  if p_status = 'cancelled' and not app.has_role(r.property_id, app.manager_roles()) then
    raise exception 'Only a supervisor can cancel a request.' using errcode = '42501';
  end if;
  update public.guest_requests set
    status = p_status,
    assignee_person_id = coalesce(assignee_person_id, case when p_status in ('in_progress', 'done') then me end),
    started_at = case when p_status = 'in_progress' then coalesce(started_at, now()) else started_at end,
    done_at = case when p_status = 'done' then now() when p_status = 'open' then null else done_at end,
    done_by = case when p_status = 'done' then me when p_status = 'open' then null else done_by end
  where id = r.id;
end $$;

-- A finished (or cancelled) work order finishes the guest request it came from.
create function app.work_order_closes_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.type = 'work_order' and new.status in ('done', 'cancelled') and old.status is distinct from new.status then
    update public.guest_requests set status = case when new.status = 'done' then 'done' else 'cancelled' end,
      done_at = case when new.status = 'done' then now() else done_at end, done_by = app.current_person_id()
    where work_order_id = new.id and status in ('open', 'in_progress');
  end if;
  return new;
end $$;
create trigger items_close_guest_request after update of status on public.items for each row execute function app.work_order_closes_request();

revoke all on function public.log_guest_request(uuid, uuid, text, text, boolean), public.set_guest_request_status(uuid, text) from public, anon;
grant execute on function public.log_guest_request(uuid, uuid, text, text, boolean), public.set_guest_request_status(uuid, text) to authenticated;

-- Go-live: steps a person confirms by hand (the rest are checked automatically on the page).
create table public.rollout_steps (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  step_key text not null check (step_key ~ '^[a-z_]{2,40}$'),
  done_at timestamptz,
  done_by uuid references public.people (id),
  note text not null default '' check (length(note) <= 500),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index rollout_steps_unique on public.rollout_steps (property_id, step_key) where archived_at is null;
select app.setup_table('public.rollout_steps');
create policy rollout_steps_select on public.rollout_steps for select to authenticated using (app.has_role(property_id, app.manager_roles()));
create policy rollout_steps_insert on public.rollout_steps for insert to authenticated with check (app.has_role(property_id, app.manager_roles()));
create policy rollout_steps_update on public.rollout_steps for update to authenticated
  using (app.has_role(property_id, app.manager_roles())) with check (app.has_role(property_id, app.manager_roles()));

alter table public.hotel_settings add column go_live_on date;
