-- =============================================================================
-- Parts and materials on work orders.
--   * Supply items gain the category 'parts' (maintenance parts and materials
--     kept in stock at a property: filters, bulbs, flappers, paint).
--   * work_order_parts: each part or material used on a work order, either
--     taken from that property's stock or bought for the job (where from, and
--     what it cost). Quantities can be fractions for bought materials
--     (2.5 gallons); stock is counted in whole units.
--   * Taking from stock lowers on hand; a low item joins that property's own
--     draft supply order (one property per order, hard rule 5). Removing a line
--     (it's archived, never deleted) puts the stock back.
--   * Work orders gain parts_cost, kept in step with their lines. The existing
--     cost field stays for the vendor's bill or other costs; the total is both.
--   * Maintenance staff and managers at the property add parts while the work
--     order is open; after it's closed only a manager can correct the list.
-- =============================================================================

alter table public.supply_items drop constraint supply_items_category_check;
alter table public.supply_items add constraint supply_items_category_check
  check (category in ('linen', 'amenity', 'cleaning', 'paper', 'parts', 'other'));

alter table public.items
  add column parts_cost numeric(12, 2) not null default 0 check (parts_cost >= 0);

create table public.work_order_parts (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  item_id uuid not null references public.items (id),
  supply_item_id uuid references public.supply_items (id),
  source text not null check (source in ('stock', 'bought')),
  name text not null check (length(btrim(name)) between 1 and 120),
  unit text not null default 'each' check (length(unit) between 1 and 40),
  quantity numeric(10, 2) not null check (quantity > 0 and quantity <= 100000),
  unit_cost numeric(10, 2) check (unit_cost is null or unit_cost between 0 and 1000000),
  cost numeric(12, 2) check (cost is null or cost >= 0),
  bought_from text check (bought_from is null or length(bought_from) <= 120),
  used_by uuid references public.people (id) default app.current_person_id(),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint work_order_parts_stock_has_item check ((source = 'stock') = (supply_item_id is not null))
);
create index work_order_parts_item_idx on public.work_order_parts (item_id) where archived_at is null;
create index work_order_parts_property_idx on public.work_order_parts (property_id, created_at);
select app.setup_table('public.work_order_parts');
create policy work_order_parts_select on public.work_order_parts for select to authenticated
  using (app.has_role(property_id, app.maint_roles()));
-- Added and removed only through the functions below (they keep stock and totals right).
revoke insert, update on public.work_order_parts from authenticated;

-- Keep a work order's parts total in step with its lines.
create function app.refresh_parts_cost(p_item uuid) returns void
language sql security definer set search_path = '' as $$
  update public.items set parts_cost = coalesce((select sum(cost) from public.work_order_parts where item_id = p_item and archived_at is null), 0)
  where id = p_item;
$$;
revoke all on function app.refresh_parts_cost(uuid) from public, anon, authenticated;

-- Can the current person change this work order's parts list?
create function app.can_edit_parts(w public.items) returns boolean
language sql stable security definer set search_path = '' as $$
  select w.type = 'work_order' and w.archived_at is null and w.property_id is not null
     and (app.has_role(w.property_id, app.manager_roles())
          or (w.status in ('open', 'in_progress', 'waiting') and app.has_role(w.property_id, app.maint_roles())))
$$;

-- Record a part or material used on a work order.
--   From stock: pass p_supply_item (one of this property's supply items); the cost defaults to its cost each.
--   Bought for the job: pass p_name (and optionally where it was bought and the cost each).
create function public.add_work_order_part(
  p_work_order uuid, p_quantity numeric, p_supply_item uuid default null, p_name text default null,
  p_unit text default null, p_unit_cost numeric default null, p_bought_from text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare w public.items; s public.supply_items; v_id uuid; v_cost numeric; v_unit_cost numeric;
begin
  select * into w from public.items where id = p_work_order and type = 'work_order' and archived_at is null for update;
  if not found then raise exception 'Work order not found.' using errcode = 'P0002'; end if;
  if not app.can_edit_parts(w) then
    raise exception 'Only maintenance staff and managers at this property add parts (and only a manager once it''s closed).' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity > 100000 then raise exception 'Enter how many were used.' using errcode = '22023'; end if;
  if p_unit_cost is not null and (p_unit_cost < 0 or p_unit_cost > 1000000) then raise exception 'Enter a cost between 0 and 1,000,000.' using errcode = '22023'; end if;
  if length(coalesce(p_bought_from, '')) > 120 then raise exception 'Keep "where from" under 120 characters.' using errcode = '22023'; end if;

  if p_supply_item is not null then
    select * into s from public.supply_items where id = p_supply_item and archived_at is null for update;
    if not found then raise exception 'That stock item wasn''t found.' using errcode = 'P0002'; end if;
    if s.property_id <> w.property_id then
      raise exception 'That stock is at a different property. Each property uses its own stock.' using errcode = '23514';
    end if;
    if p_quantity <> trunc(p_quantity) then raise exception 'Stock is counted in whole units.' using errcode = '22023'; end if;
    v_unit_cost := coalesce(p_unit_cost, s.cost_each);
    v_cost := case when v_unit_cost is null then null else round(p_quantity * v_unit_cost, 2) end;
    insert into public.work_order_parts (property_id, item_id, supply_item_id, source, name, unit, quantity, unit_cost, cost, is_sample)
      values (w.property_id, w.id, s.id, 'stock', s.name, s.unit, p_quantity, v_unit_cost, v_cost, w.is_sample)
      returning id into v_id;
    -- On hand can't go below zero; a recount fixes the estimate.
    update public.supply_items set on_hand = greatest(0, on_hand - p_quantity::integer) where id = s.id;
    perform app.refresh_supply_draft(w.property_id);
  else
    if length(btrim(coalesce(p_name, ''))) = 0 then raise exception 'Say what was used.' using errcode = '22023'; end if;
    if length(btrim(p_name)) > 120 then raise exception 'Keep the name under 120 characters.' using errcode = '22023'; end if;
    v_cost := case when p_unit_cost is null then null else round(p_quantity * p_unit_cost, 2) end;
    insert into public.work_order_parts (property_id, item_id, source, name, unit, quantity, unit_cost, cost, bought_from, is_sample)
      values (w.property_id, w.id, 'bought', btrim(p_name), coalesce(nullif(btrim(coalesce(p_unit, '')), ''), 'each'), p_quantity, p_unit_cost, v_cost,
              nullif(btrim(coalesce(p_bought_from, '')), ''), w.is_sample)
      returning id into v_id;
  end if;
  perform app.refresh_parts_cost(w.id);
  return v_id;
end $$;

-- Take a line off (entered by mistake): it's archived, and stock taken from the shelf goes back.
create function public.remove_work_order_part(p_part uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.work_order_parts; w public.items;
begin
  select * into p from public.work_order_parts where id = p_part and archived_at is null for update;
  if not found then raise exception 'That line wasn''t found.' using errcode = 'P0002'; end if;
  select * into w from public.items where id = p.item_id;
  if not app.can_edit_parts(w) then
    raise exception 'Only maintenance staff and managers at this property change parts (and only a manager once it''s closed).' using errcode = '42501';
  end if;
  update public.work_order_parts set archived_at = now(), archived_by = app.current_person_id() where id = p.id;
  if p.source = 'stock' then
    update public.supply_items set on_hand = least(100000, on_hand + p.quantity::integer) where id = p.supply_item_id;
    perform app.refresh_supply_draft(p.property_id);
  end if;
  perform app.refresh_parts_cost(p.item_id);
end $$;

revoke all on function public.add_work_order_part(uuid, numeric, uuid, text, text, numeric, text), public.remove_work_order_part(uuid) from public, anon;
grant execute on function public.add_work_order_part(uuid, numeric, uuid, text, text, numeric, text), public.remove_work_order_part(uuid) to authenticated;

-- parts_cost is kept by the functions above; nobody sets it by hand.
create function app.items_parts_cost_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.parts_cost is distinct from old.parts_cost and current_user = 'authenticated' then
    new.parts_cost := old.parts_cost;
  end if;
  return new;
end $$;
create trigger items_parts_cost_guard before update on public.items for each row execute function app.items_parts_cost_guard();
