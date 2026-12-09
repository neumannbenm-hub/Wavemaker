-- =============================================================================
-- Phase 5a: hotel room board (pilot: The Warren, on Mews).
--   * hotel_zones: floors and zones, configured per hotel.
--   * Housekeeping status on each room (unit), DND, out-of-order reason, and the
--     PMS's own room status mirrored alongside.
--   * room_status_history: every status change, who/what made it.
--   * pms_events: raw booking-system events, idempotent on (system, event_id),
--     used by the task rules in 5b.
--   * Write-back of room status to the PMS is off unless the Owner turns on the
--     connection's write switch, and then each write needs an in-context approval
--     and is logged in integration_writes (hard rule 8).
-- =============================================================================

create table public.hotel_zones (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  name text not null check (length(btrim(name)) between 1 and 60),
  kind text not null default 'floor' check (kind in ('floor', 'zone')),
  sort integer not null default 100,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index hotel_zones_unique on public.hotel_zones (property_id, lower(name)) where archived_at is null;
select app.setup_table('public.hotel_zones');
create policy hotel_zones_select on public.hotel_zones for select to authenticated using (app.has_role(property_id));
create policy hotel_zones_insert on public.hotel_zones for insert to authenticated with check (app.has_role(property_id, array['owner', 'gm']::public.app_role[]));
create policy hotel_zones_update on public.hotel_zones for update to authenticated
  using (app.has_role(property_id, array['owner', 'gm']::public.app_role[])) with check (app.has_role(property_id, array['owner', 'gm']::public.app_role[]));

alter table public.units
  add column zone_id uuid references public.hotel_zones (id),
  add column sort integer not null default 100,
  add column hk_status text not null default 'dirty'
    check (hk_status in ('dirty', 'in_progress', 'clean', 'inspected', 'out_of_order', 'out_of_service')),
  add column dnd boolean not null default false,
  add column hk_status_at timestamptz,
  add column hk_status_by uuid references public.people (id),
  add column out_of_order_reason text,
  add column pms_room_status text,
  add column pms_status_at timestamptz;

create table public.room_status_history (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units (id),
  property_id uuid not null references public.properties (id),
  from_status text,
  to_status text not null,
  dnd boolean,
  note text not null default '',
  source text not null default 'app' check (source in ('app', 'pms', 'rule')),
  changed_by uuid references public.people (id),
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid
);
create index room_status_history_unit_idx on public.room_status_history (unit_id, created_at desc);
select app.setup_table('public.room_status_history');
create policy room_status_history_select on public.room_status_history for select to authenticated using (app.has_role(property_id));
revoke insert, update on public.room_status_history from authenticated;

create table public.pms_events (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid references public.integration_connections (id),
  system public.pms_system not null,
  property_id uuid references public.properties (id),
  event_id text not null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid,
  unique (system, event_id)
);
select app.setup_table('public.pms_events');
create policy pms_events_select on public.pms_events for select to authenticated using (app.is_owner());
revoke insert, update on public.pms_events from authenticated;

-- Change a room's housekeeping status (or DND). Room attendants can move a room through
-- dirty → in progress → clean; inspected and out-of-order/service are for managers.
-- Out of order/service needs a reason and opens a work order. Returns whether the
-- PMS write-back switch is on (then the app asks for an in-context approval).
create function public.set_room_status(p_unit uuid, p_status text, p_note text default '', p_dnd boolean default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u public.units; mgr boolean; v_item uuid; writes boolean;
begin
  select * into u from public.units where id = p_unit and archived_at is null for update;
  if not found then raise exception 'Room not found.' using errcode = 'P0002'; end if;
  if not app.has_role(u.property_id) then raise exception 'You don''t work at this hotel.' using errcode = '42501'; end if;
  mgr := app.has_role(u.property_id, app.manager_roles());
  if p_status not in ('dirty', 'in_progress', 'clean', 'inspected', 'out_of_order', 'out_of_service') then
    raise exception 'Unknown status.' using errcode = '22023';
  end if;
  if p_status in ('inspected', 'out_of_order', 'out_of_service') and not mgr then
    raise exception 'Only a supervisor can mark a room %.', replace(p_status, '_', ' ') using errcode = '42501';
  end if;
  if u.hk_status in ('out_of_order', 'out_of_service') and p_status <> u.hk_status and not mgr then
    raise exception 'Only a supervisor can return this room to service.' using errcode = '42501';
  end if;
  if p_status in ('out_of_order', 'out_of_service') and coalesce(btrim(p_note), '') = '' then
    raise exception 'Say why the room is out of order.' using errcode = '22023';
  end if;

  update public.units set
    hk_status = p_status, hk_status_at = now(), hk_status_by = app.current_person_id(),
    dnd = coalesce(p_dnd, dnd),
    out_of_order_reason = case when p_status in ('out_of_order', 'out_of_service') then btrim(p_note) else null end
  where id = p_unit;
  insert into public.room_status_history (unit_id, property_id, from_status, to_status, dnd, note, source, changed_by, is_sample)
    values (u.id, u.property_id, u.hk_status, p_status, coalesce(p_dnd, u.dnd), coalesce(p_note, ''), 'app', app.current_person_id(), u.is_sample);

  -- Out of order: open a work order on the room (one open work order per room at a time).
  if p_status in ('out_of_order', 'out_of_service') and u.hk_status not in ('out_of_order', 'out_of_service') then
    select id into v_item from public.items where unit_id = u.id and type = 'work_order' and status in ('open', 'in_progress', 'waiting') and archived_at is null limit 1;
    if v_item is null then
      insert into public.items (type, title, body, priority, property_id, unit_id, category_id, created_by, source, is_sample)
        values ('work_order', 'Room ' || u.name || ': ' || left(btrim(p_note), 200), btrim(p_note),
                case when p_status = 'out_of_order' then 'high' else 'normal' end, u.property_id, u.id,
                (select id from public.work_categories where slug = 'maintenance' and archived_at is null), app.current_person_id(), 'room_board', u.is_sample)
        returning id into v_item;
    end if;
  end if;

  select coalesce(bool_or(c.writes_enabled), false) into writes
    from public.integration_connections c join public.properties p on p.id = u.property_id
    where c.system::text = p.pms_system::text and c.archived_at is null;
  return jsonb_build_object('from', u.hk_status, 'to', p_status, 'work_order', v_item, 'writeback', writes and mgr);
end $$;

create function public.set_room_dnd(p_unit uuid, p_dnd boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.units;
begin
  select * into u from public.units where id = p_unit and archived_at is null;
  if not found then raise exception 'Room not found.' using errcode = 'P0002'; end if;
  if not app.has_role(u.property_id) then raise exception 'You don''t work at this hotel.' using errcode = '42501'; end if;
  update public.units set dnd = p_dnd where id = p_unit;
  insert into public.room_status_history (unit_id, property_id, from_status, to_status, dnd, note, source, changed_by, is_sample)
    values (u.id, u.property_id, u.hk_status, u.hk_status, p_dnd, case when p_dnd then 'Do not disturb' else 'DND cleared' end, 'app', app.current_person_id(), u.is_sample);
end $$;

-- Queue one approved write of a room status to the booking system. Only when the Owner
-- has turned on that connection's write switch, and only from an answered decision.
create function public.queue_room_status_write(p_unit uuid, p_decision uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.units; c public.integration_connections; d public.decisions; v_id uuid;
begin
  select * into u from public.units where id = p_unit;
  if not found or not app.has_role(u.property_id, app.manager_roles()) then raise exception 'Managers of this hotel only.' using errcode = '42501'; end if;
  select * into d from public.decisions where id = p_decision;
  if not found or d.kind <> 'pms_room_status' or d.status not in ('answered', 'executed') or d.answered_by is null then
    raise exception 'A person must approve this write first.' using errcode = 'P0001';
  end if;
  select ic.* into c from public.integration_connections ic join public.properties p on p.id = u.property_id
    where ic.system::text = p.pms_system::text and ic.archived_at is null limit 1;
  if c.id is null or not c.writes_enabled then
    insert into public.integration_writes (connection_id, system, entity_type, entity_id, payload, decision_id, result, error, triggered_by_person, is_sample)
      values (c.id, coalesce(c.system::text, 'unknown'), 'room_status', u.id, jsonb_build_object('room', u.pms_unit_id, 'status', u.hk_status), p_decision,
              'blocked', 'The write switch for this connection is off.', app.current_person_id(), u.is_sample)
      returning id into v_id;
    return v_id;
  end if;
  insert into public.integration_writes (connection_id, system, entity_type, entity_id, payload, decision_id, result, triggered_by_person, is_sample)
    values (c.id, c.system::text, 'room_status', u.id, jsonb_build_object('room', u.pms_unit_id, 'status', u.hk_status), p_decision, 'pending', app.current_person_id(), u.is_sample)
    returning id into v_id;
  return v_id;
end $$;

revoke all on function public.set_room_status(uuid, text, text, boolean), public.set_room_dnd(uuid, boolean), public.queue_room_status_write(uuid, uuid) from public, anon;
grant execute on function public.set_room_status(uuid, text, text, boolean), public.set_room_dnd(uuid, boolean), public.queue_room_status_write(uuid, uuid) to authenticated;

-- Live board: room changes are pushed to signed-in viewers (row-level security still applies).
alter publication supabase_realtime add table public.units;
