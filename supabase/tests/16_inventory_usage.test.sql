-- Inventory that follows the work: a finished clean records its supply use and draws stock down
-- (fractions carry over), a low item joins the property's own draft order, a recount resets the
-- estimate, and usage is visible to managers only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

create function pg_temp.login(p_email text, p_aal text default 'aal1') returns void language plpgsql as $$
declare uid uuid;
begin
  reset role;
  select id into uid from auth.users where email = p_email;
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'aal', p_aal, 'email', p_email)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
grant execute on function pg_temp.login(text, text) to authenticated;
create function pg_temp.on_hand(p_name text) returns integer language sql as $$
  select on_hand from public.supply_items where property_id = 'd0000000-0000-4000-8000-000000000005' and name = p_name and archived_at is null;
$$;
create function pg_temp.clean(p_id uuid, p_type text, p_room text) returns void language sql as $$
  insert into public.jobs (id, kind, task_type, task_key, title, property_id, unit_id, window_start, window_end, estimated_minutes, assignee_person_id, status, source, is_sample)
  values (p_id, 'hk_room', p_type, 'inv:' || p_id, 'Test clean', 'd0000000-0000-4000-8000-000000000005',
    (select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000005' and name = p_room), now(), now() + interval '4 hours', 30,
    'b0000000-0000-4000-8000-000000000008', 'scheduled', 'generated', true);
  update public.jobs set status = 'completed', checked_out_at = now() where id = p_id;
$$;

reset role;
update public.hotel_settings set inspection_rate = 0, inspect_arrivals = false where property_id = 'd0000000-0000-4000-8000-000000000005';
select pg_temp.clean('e1000000-0000-4000-8000-000000000001', 'departure', '101');
select is(pg_temp.on_hand('Shampoo'), 148, 'a checkout clean uses 2 shampoo');
select is((select count(*)::int from public.supply_usage where job_id = 'e1000000-0000-4000-8000-000000000001'), 5, 'and records each supply it used');
select is((select cost from public.supply_usage u join public.supply_items s on s.id = u.supply_item_id where u.job_id = 'e1000000-0000-4000-8000-000000000001' and s.name = 'Shampoo'), 1.20::numeric,
  'with its cost');

-- Half a bottle per stayover: the first stayover carries the half, the second takes a bottle.
select pg_temp.clean('e1000000-0000-4000-8000-000000000002', 'stayover', '102');
select is(pg_temp.on_hand('Shampoo'), 148, 'half a bottle is carried, not rounded away');
select pg_temp.clean('e1000000-0000-4000-8000-000000000003', 'stayover', '103');
select is(pg_temp.on_hand('Shampoo'), 147, 'the second half takes a whole bottle');

-- Finishing the same task again (e.g. a status flip) doesn't use supplies twice.
update public.jobs set status = 'in_progress' where id = 'e1000000-0000-4000-8000-000000000001';
update public.jobs set status = 'completed' where id = 'e1000000-0000-4000-8000-000000000001';
select is(pg_temp.on_hand('Shampoo'), 147, 'the same clean never uses supplies twice');

-- Going low adds it to this hotel's own draft order.
update public.supply_items set on_hand = 61 where property_id = 'd0000000-0000-4000-8000-000000000005' and name = 'Shampoo';
select pg_temp.clean('e1000000-0000-4000-8000-000000000004', 'departure', '104');
select is((select l.quantity from public.supply_order_lines l join public.supply_orders o on o.id = l.order_id
  where o.property_id = 'd0000000-0000-4000-8000-000000000005' and o.status = 'draft' and l.name = 'Shampoo' and l.archived_at is null), 141,
  'a low item joins the hotel''s draft order, topped up to par');
select is((select count(distinct o.property_id)::int from public.supply_order_lines l join public.supply_orders o on o.id = l.order_id
  where l.supply_item_id in (select id from public.supply_items where property_id = 'd0000000-0000-4000-8000-000000000005') and l.archived_at is null), 1,
  'the order is the hotel''s own');

-- A recount replaces the estimate.
select pg_temp.login('owner@sample.test', 'aal2');
select lives_ok($$select public.count_supply((select id from public.supply_items where property_id = 'd0000000-0000-4000-8000-000000000005' and name = 'Shampoo'), 180)$$, 'a recount');
reset role;
select is((select usage_carry from public.supply_items where property_id = 'd0000000-0000-4000-8000-000000000005' and name = 'Shampoo'), 0::numeric, 'clears the carried fraction');

select pg_temp.login('attendant1@sample.test');
select is((select count(*)::int from public.supply_usage), 0, 'staff don''t see usage and cost records');

select * from finish();
rollback;
