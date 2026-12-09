-- =============================================================================
-- Phase 5e: maintenance, equipment and vendor work orders.
--   * assets: the equipment at each property (and room): make, model, serial,
--     warranty, the vendor who services it, and whether it's working.
--   * maintenance_plans: preventive work on a schedule ("clean the PTAC filter
--     every 3 months"). The worker turns each due date into one work order,
--     a set number of days ahead (each due date only once).
--   * work orders (items of type work_order) gain: the asset, the plan and due
--     date it came from, "takes the room out of order", start time, labor
--     minutes, a completion note, and when a person sent the vendor request.
--   * A hotel room with an active "takes the room out" work order is out of
--     order; when the last one is done it returns to dirty (it needs a clean).
--     A preventive one only takes the room out once work starts.
--   * Maintenance staff see and update their property's work orders.
-- Vendor emails stay drafts in the person's own email app (hard rule 2).
-- =============================================================================

create function app.maint_roles() returns public.app_role[]
language sql immutable set search_path = '' as $$ select array['owner', 'gm', 'hk_lead', 'maintenance']::public.app_role[] $$;

create table public.assets (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  unit_id uuid references public.units (id),
  location text not null default '' check (length(location) <= 120),
  name text not null check (length(btrim(name)) between 1 and 160),
  kind text not null default 'other' check (length(kind) between 1 and 60),
  make text, model text, serial_number text,
  installed_on date,
  warranty_until date,
  vendor_id uuid references public.vendors (id),
  status text not null default 'in_service' check (status in ('in_service', 'needs_repair', 'out_of_service')),
  notes text not null default '' check (length(notes) <= 4000),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index assets_property_idx on public.assets (property_id) where archived_at is null;
select app.setup_table('public.assets');
create policy assets_select on public.assets for select to authenticated using (app.has_role(property_id));
create policy assets_insert on public.assets for insert to authenticated with check (app.has_role(property_id, app.maint_roles()));
create policy assets_update on public.assets for update to authenticated
  using (app.has_role(property_id, app.maint_roles())) with check (app.has_role(property_id, app.maint_roles()));

create table public.maintenance_plans (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  unit_id uuid references public.units (id),
  asset_id uuid references public.assets (id),
  title text not null check (length(btrim(title)) between 1 and 200),
  body text not null default '' check (length(body) <= 4000),
  every_count integer not null check (every_count between 1 and 365),
  every_unit text not null check (every_unit in ('day', 'week', 'month', 'year')),
  next_due_on date not null,
  lead_days integer not null default 7 check (lead_days between 0 and 90),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assignee_person_id uuid references public.people (id),
  vendor_id uuid references public.vendors (id),
  blocks_room boolean not null default false,
  estimated_minutes integer check (estimated_minutes is null or estimated_minutes between 1 and 10080),
  active boolean not null default true,
  last_generated_on date,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.maintenance_plans');
create policy maintenance_plans_select on public.maintenance_plans for select to authenticated using (app.has_role(property_id, app.maint_roles()));
create policy maintenance_plans_insert on public.maintenance_plans for insert to authenticated with check (app.has_role(property_id, app.manager_roles()));
create policy maintenance_plans_update on public.maintenance_plans for update to authenticated
  using (app.has_role(property_id, app.manager_roles())) with check (app.has_role(property_id, app.manager_roles()));

alter table public.items
  add column asset_id uuid references public.assets (id),
  add column pm_plan_id uuid references public.maintenance_plans (id),
  add column pm_due_on date,
  add column blocks_room boolean not null default false,
  add column started_at timestamptz,
  add column labor_minutes integer check (labor_minutes is null or labor_minutes between 0 and 100000),
  add column completion_note text not null default '' check (length(completion_note) <= 4000),
  add column vendor_requested_at timestamptz,
  add column vendor_eta date;
create unique index items_pm_due_unique on public.items (pm_plan_id, pm_due_on) where pm_plan_id is not null and archived_at is null;
create index items_asset_idx on public.items (asset_id) where asset_id is not null;

-- Maintenance staff work their property's work orders.
create policy items_select_maintenance on public.items for select to authenticated
  using (type = 'work_order' and property_id is not null and app.has_role(property_id, array['maintenance']::public.app_role[]));
create policy items_update_maintenance on public.items for update to authenticated
  using (type = 'work_order' and property_id is not null and app.has_role(property_id, array['maintenance']::public.app_role[]))
  with check (type = 'work_order' and property_id is not null and app.has_role(property_id, array['maintenance']::public.app_role[]));

-- The room, asset and plan of a work order (or plan, or asset) must be at the same property.
create function app.same_property_refs() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_unit uuid := null; v_asset uuid := null; v_plan uuid := null;
begin
  if tg_table_name in ('items', 'maintenance_plans', 'assets') then v_unit := new.unit_id; end if;
  if tg_table_name in ('items', 'maintenance_plans') then v_asset := new.asset_id; end if;
  if tg_table_name = 'items' then v_plan := new.pm_plan_id; end if;
  if v_unit is not null and not exists (select 1 from public.units where id = v_unit and property_id = new.property_id) then
    raise exception 'That room is at a different property.' using errcode = '23514';
  end if;
  if v_asset is not null and not exists (select 1 from public.assets where id = v_asset and property_id = new.property_id) then
    raise exception 'That equipment is at a different property.' using errcode = '23514';
  end if;
  if v_plan is not null and not exists (select 1 from public.maintenance_plans where id = v_plan and property_id = new.property_id) then
    raise exception 'That maintenance plan is for a different property.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger assets_same_property before insert or update on public.assets for each row execute function app.same_property_refs();
create trigger maintenance_plans_same_property before insert or update on public.maintenance_plans for each row execute function app.same_property_refs();
create trigger items_same_property before insert or update of unit_id, asset_id, pm_plan_id, property_id on public.items for each row execute function app.same_property_refs();

-- Work order bookkeeping before it's saved: start time; out-of-order rooms from the board are taken out by it.
create function app.work_order_before() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.type <> 'work_order' then return new; end if;
  if tg_op = 'INSERT' and new.source = 'room_board' then new.blocks_room := true; end if;
  if new.status = 'in_progress' and new.started_at is null then new.started_at := now(); end if;
  return new;
end $$;
create trigger items_work_order_before before insert or update on public.items for each row execute function app.work_order_before();

-- Is this work order keeping its room out of order right now?
create function app.wo_holds_room(i public.items) returns boolean
language sql stable set search_path = '' as $$
  select i.type = 'work_order' and i.blocks_room and i.unit_id is not null and i.archived_at is null
     and i.status in ('open', 'in_progress', 'waiting') and (i.pm_plan_id is null or i.started_at is not null)
$$;

-- After a work order changes: the room goes out of order / back to dirty, the equipment needs repair / is working again.
create function app.work_order_after() returns trigger
language plpgsql security definer set search_path = '' as $$
declare room public.units; holds boolean; held boolean; others boolean; hotel boolean;
begin
  if new.type <> 'work_order' then return new; end if;
  holds := app.wo_holds_room(new);
  held := tg_op = 'UPDATE' and app.wo_holds_room(old);

  if new.unit_id is not null and holds is distinct from held then
    select * into room from public.units where id = new.unit_id for update;
    select p.business_unit = 'hotel' into hotel from public.properties p where p.id = room.property_id;
    if coalesce(hotel, false) then
      if holds and room.hk_status not in ('out_of_order', 'out_of_service') then
        update public.units set hk_status = 'out_of_order', hk_status_at = now(), hk_status_by = app.current_person_id(), out_of_order_reason = left(new.title, 300)
          where id = room.id;
        insert into public.room_status_history (unit_id, property_id, from_status, to_status, note, source, changed_by, is_sample)
          values (room.id, room.property_id, room.hk_status, 'out_of_order', 'Work order: ' || new.title, 'rule', app.current_person_id(), room.is_sample);
      elsif not holds and room.hk_status in ('out_of_order', 'out_of_service') then
        select exists (select 1 from public.items x where x.unit_id = room.id and x.id <> new.id and app.wo_holds_room(x)) into others;
        if not others then
          update public.units set hk_status = 'dirty', hk_status_at = now(), hk_status_by = app.current_person_id(), out_of_order_reason = null where id = room.id;
          insert into public.room_status_history (unit_id, property_id, from_status, to_status, note, source, changed_by, is_sample)
            values (room.id, room.property_id, room.hk_status, 'dirty', 'Work order ' || new.status || ': ' || new.title || ' (needs a clean)', 'rule', app.current_person_id(), room.is_sample);
        end if;
      end if;
    end if;
  end if;

  -- Equipment: a repair (not routine preventive work) marks it as needing repair until it's done.
  if new.asset_id is not null and new.pm_plan_id is null then
    if new.status in ('open', 'in_progress', 'waiting') and new.archived_at is null then
      update public.assets set status = 'needs_repair' where id = new.asset_id and status = 'in_service';
    elsif not exists (select 1 from public.items x where x.asset_id = new.asset_id and x.id <> new.id and x.pm_plan_id is null
                        and x.status in ('open', 'in_progress', 'waiting') and x.archived_at is null) then
      update public.assets set status = 'in_service' where id = new.asset_id and status = 'needs_repair';
    end if;
  end if;
  return new;
end $$;
create trigger items_work_order_after after insert or update on public.items for each row execute function app.work_order_after();

-- Turn due preventive plans into work orders: one per due date, lead_days ahead.
-- A plan that fell behind gets one work order for its oldest missed date, then moves to its next future date.
create function app.generate_maintenance(p_today date default current_date, p_property uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare pl public.maintenance_plans; made integer := 0; v_id uuid; step interval; nxt date; tz text; room_name text; asset_name text;
begin
  for pl in
    select * from public.maintenance_plans
    where active and archived_at is null and next_due_on - lead_days <= p_today and (p_property is null or property_id = p_property)
    for update
  loop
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
    step := ('1 ' || pl.every_unit)::interval * pl.every_count;
    nxt := (pl.next_due_on + step)::date;
    while nxt < p_today loop nxt := (nxt + step)::date; end loop;
    update public.maintenance_plans set next_due_on = nxt, last_generated_on = p_today where id = pl.id;
  end loop;
  return made;
end $$;
revoke all on function app.generate_maintenance(date, uuid) from public, anon, authenticated;

-- A manager makes this property's due preventive work orders now (instead of waiting for the morning run).
create function public.generate_maintenance_now(p_property uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_role(p_property, app.manager_roles()) then raise exception 'Only managers run maintenance plans.' using errcode = '42501'; end if;
  return app.generate_maintenance(current_date, p_property);
end $$;
revoke all on function public.generate_maintenance_now(uuid) from public, anon;
grant execute on function public.generate_maintenance_now(uuid) to authenticated;

-- Equipment documents and photos (manuals, warranty, nameplate) use the existing attachments.
alter table public.attachments drop constraint attachments_entity_type_check;
alter table public.attachments add constraint attachments_entity_type_check
  check (entity_type in ('checklist_run_item', 'item', 'job', 'property', 'claim', 'lost_found', 'checklist_template_item', 'asset'));
create policy attachments_select_maintenance on public.attachments for select to authenticated
  using (entity_type in ('item', 'asset') and app.has_role(property_id, array['maintenance']::public.app_role[]));
