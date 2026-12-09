-- =============================================================================
-- Phase 5f: inventory that follows the work.
--   * Supply items gain a category, a storage closet (a hotel zone), what one
--     checkout clean and one stayover use, and a unit cost.
--   * When a room clean is finished, its use is recorded (supply_usage) and
--     drawn from on hand (fractions carry over: 0.5 bottle per stayover is one
--     bottle every second room). A low item joins that property's draft order,
--     as before (one property per order, hard rule 5).
--   * A recount replaces the estimate and clears the carried fraction.
--   * A hotel can set a target for cleaning minutes per occupied room.
-- =============================================================================

alter table public.supply_items
  add column category text not null default 'other' check (category in ('linen', 'amenity', 'cleaning', 'paper', 'other')),
  add column zone_id uuid references public.hotel_zones (id),
  add column per_departure numeric(6, 2) not null default 0 check (per_departure between 0 and 1000),
  add column per_stayover numeric(6, 2) not null default 0 check (per_stayover between 0 and 1000),
  add column cost_each numeric(10, 2) check (cost_each is null or cost_each between 0 and 100000),
  add column usage_carry numeric(10, 3) not null default 0;

alter table public.hotel_settings
  add column target_minutes_per_occupied_room numeric(6, 1) check (target_minutes_per_occupied_room is null or target_minutes_per_occupied_room between 1 and 600);

create table public.supply_usage (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  supply_item_id uuid not null references public.supply_items (id),
  job_id uuid not null references public.jobs (id),
  used_on date not null,
  quantity numeric(10, 3) not null check (quantity >= 0),
  cost numeric(12, 2),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index supply_usage_once on public.supply_usage (job_id, supply_item_id) where archived_at is null;
create index supply_usage_property_day on public.supply_usage (property_id, used_on);
select app.setup_table('public.supply_usage');
create policy supply_usage_select on public.supply_usage for select to authenticated using (app.has_role(property_id, app.manager_roles()));
revoke insert, update on public.supply_usage from authenticated;

-- A finished room clean uses its supplies.
create function app.hk_supply_usage() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s record; qty numeric; tz text; day date; whole integer; any_used boolean := false;
begin
  if new.kind <> 'hk_room' or new.status <> 'completed' or old.status = 'completed' then return new; end if;
  if new.task_type not in ('departure', 'room_move', 'stayover') then return new; end if;
  select timezone into tz from public.properties where id = new.property_id;
  day := (coalesce(new.checked_out_at, now()) at time zone coalesce(tz, 'America/New_York'))::date;
  for s in
    select * from public.supply_items
    where property_id = new.property_id and archived_at is null
      and (case when new.task_type = 'stayover' then per_stayover else per_departure end) > 0
    for update
  loop
    qty := case when new.task_type = 'stayover' then s.per_stayover else s.per_departure end;
    insert into public.supply_usage (property_id, supply_item_id, job_id, used_on, quantity, cost, is_sample)
      values (new.property_id, s.id, new.id, day, qty, round(qty * s.cost_each, 2), new.is_sample)
      on conflict (job_id, supply_item_id) where archived_at is null do nothing;
    if not found then continue; end if;
    whole := floor(s.usage_carry + qty);
    update public.supply_items set on_hand = greatest(0, on_hand - whole), usage_carry = s.usage_carry + qty - whole where id = s.id;
    any_used := true;
  end loop;
  if any_used then perform app.refresh_supply_draft(new.property_id); end if;
  return new;
end $$;
create trigger jobs_hk_supply_usage after update of status on public.jobs for each row execute function app.hk_supply_usage();

-- A recount is the truth: it replaces the running estimate.
create or replace function public.count_supply(p_item uuid, p_on_hand integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.supply_items;
begin
  select * into s from public.supply_items where id = p_item and archived_at is null;
  if not found then raise exception 'Supply item not found.' using errcode = 'P0002'; end if;
  if not app.has_role(s.property_id) then raise exception 'You don''t work at this property.' using errcode = '42501'; end if;
  if p_on_hand < 0 or p_on_hand > 100000 then raise exception 'Enter a count between 0 and 100000.' using errcode = '22023'; end if;
  update public.supply_items set on_hand = p_on_hand, usage_carry = 0, counted_at = now(), counted_by = app.current_person_id() where id = p_item;
  return app.refresh_supply_draft(s.property_id);
end $$;

-- The storage closet must be one of the same property's zones.
create function app.supply_zone_same_property() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.zone_id is not null and not exists (select 1 from public.hotel_zones where id = new.zone_id and property_id = new.property_id) then
    raise exception 'That storage area is at a different property.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger supply_items_zone_same_property before insert or update of zone_id, property_id on public.supply_items
  for each row execute function app.supply_zone_same_property();
