-- Parts and materials on work orders: taking from stock lowers on hand and adds the cost, a low part joins
-- the property's own draft order, bought materials record where from and the cost, removing a line puts the
-- stock back, another property's stock can't be used, only maintenance and managers add parts (managers only
-- after closing), parts_cost can't be set by hand, codes are rejected, and nothing is hard-deleted.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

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
create function pg_temp.stock(p_name text) returns uuid language sql as $$
  select id from public.supply_items where property_id = 'd0000000-0000-4000-8000-000000000005' and name = p_name and archived_at is null;
$$;
create function pg_temp.on_hand(p_name text) returns integer language sql as $$
  select on_hand from public.supply_items where id = pg_temp.stock(p_name);
$$;
grant execute on function pg_temp.stock(text), pg_temp.on_hand(text) to authenticated;
create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;

reset role;
-- The sample maintenance tech also works at Sample Hotel B for this test.
insert into public.memberships (person_id, role, all_properties, property_id, is_sample)
  values ('b0000000-0000-4000-8000-000000000005', 'maintenance', false, 'd0000000-0000-4000-8000-000000000005', true);
insert into public.items (id, type, title, property_id, status, source, is_sample) values
  ('e2000000-0000-4000-8000-000000000001', 'work_order', 'Test: AC not cooling, room 104', 'd0000000-0000-4000-8000-000000000005', 'open', 'manual', true),
  ('e2000000-0000-4000-8000-000000000002', 'work_order', 'Test: porch light', 'd0000000-0000-4000-8000-000000000002', 'open', 'manual', true);
insert into ids values ('wo', 'e2000000-0000-4000-8000-000000000001');

select pg_temp.login('maintenance1@sample.test');
insert into ids values ('filters', public.add_work_order_part('e2000000-0000-4000-8000-000000000001', 2, pg_temp.stock('PTAC filter')));
select is(pg_temp.on_hand('PTAC filter'), 10, 'taking 2 filters from stock lowers on hand from 12 to 10');
select is((select cost from public.work_order_parts where id = (select id from ids where k = 'filters')), 17.00::numeric, 'and costs 2 × $8.50');
select is((select parts_cost from public.items where id = 'e2000000-0000-4000-8000-000000000001'), 17.00::numeric, 'the work order''s parts total follows');

insert into ids values ('capacitor', public.add_work_order_part('e2000000-0000-4000-8000-000000000001', 1, null, 'Run capacitor 35/5 µF', 'each', 24.99, 'Supply house'));
select is((select source || ' · ' || bought_from from public.work_order_parts where id = (select id from ids where k = 'capacitor')), 'bought · Supply house',
  'a part bought for the job records where it came from');
select lives_ok($$select public.add_work_order_part('e2000000-0000-4000-8000-000000000001', 0.5, null, 'Touch-up paint', 'gallons', null, null)$$,
  'bought materials can be fractions, and the cost can be left blank');
select is((select parts_cost from public.items where id = 'e2000000-0000-4000-8000-000000000001'), 41.99::numeric, 'the total adds bought parts (blank costs count as 0)');

select throws_ok($$select public.add_work_order_part('e2000000-0000-4000-8000-000000000001', 1.5, pg_temp.stock('LED bulb (A19)'))$$, '22023', null,
  'stock is taken in whole units');
select throws_ok($$select public.add_work_order_part('e2000000-0000-4000-8000-000000000001', 1, null, 'Spare key for door code 4412')$$, 'P0003', null,
  'access codes are rejected in part names');

-- Going low puts the part on this hotel's own draft order (hard rule 5).
select public.add_work_order_part('e2000000-0000-4000-8000-000000000001', 6, pg_temp.stock('PTAC filter'));
reset role;
select is((select l.quantity from public.supply_order_lines l join public.supply_orders o on o.id = l.order_id
  where o.property_id = 'd0000000-0000-4000-8000-000000000005' and o.status = 'draft' and l.name = 'PTAC filter' and l.archived_at is null), 16,
  'a part at its reorder point joins the hotel''s draft order, topped up to par');

-- Removing a line archives it and returns the stock.
select pg_temp.login('maintenance1@sample.test');
select lives_ok(format('select public.remove_work_order_part(%L)', (select id from ids where k = 'filters')), 'a line entered by mistake is removed');
select is(pg_temp.on_hand('PTAC filter'), 6, 'and its 2 filters go back on the shelf');
reset role;
select ok((select archived_at is not null from public.work_order_parts where id = (select id from ids where k = 'filters')), 'the line is archived, not deleted');
select is((select parts_cost from public.items where id = 'e2000000-0000-4000-8000-000000000001'), 75.99::numeric, 'and the total drops by its cost');

-- Each property uses its own stock.
select pg_temp.login('owner@sample.test', 'aal2');
select throws_ok($$select public.add_work_order_part('e2000000-0000-4000-8000-000000000002', 1, pg_temp.stock('LED bulb (A19)'))$$, '23514', null,
  'another property''s stock can''t be used');

-- Only maintenance and managers; after closing, only managers.
select pg_temp.login('attendant1@sample.test');
select throws_ok($$select public.add_work_order_part('e2000000-0000-4000-8000-000000000001', 1, null, 'Bulb')$$, '42501', null,
  'room attendants can''t add parts');
select is((select count(*)::int from public.work_order_parts), 0, 'or see the parts list');
reset role;
update public.items set status = 'done', completion_note = 'Replaced the capacitor.' where id = 'e2000000-0000-4000-8000-000000000001';
select pg_temp.login('maintenance1@sample.test');
select throws_ok($$select public.add_work_order_part('e2000000-0000-4000-8000-000000000001', 1, null, 'Bulb')$$, '42501', null,
  'maintenance staff can''t change parts once the work order is closed');
select pg_temp.login('owner@sample.test', 'aal2');
select lives_ok($$select public.add_work_order_part('e2000000-0000-4000-8000-000000000001', 1, null, 'Zip ties', 'pack', 3.00)$$, 'a manager can correct it');

-- The total can't be set by hand, and lines can't be written directly.
update public.items set parts_cost = 0 where id = 'e2000000-0000-4000-8000-000000000001';
select is((select parts_cost from public.items where id = 'e2000000-0000-4000-8000-000000000001'), 78.99::numeric, 'parts_cost ignores direct changes');
select throws_ok($$insert into public.work_order_parts (property_id, item_id, source, name, quantity) values ('d0000000-0000-4000-8000-000000000005', 'e2000000-0000-4000-8000-000000000001', 'bought', 'x', 1)$$,
  '42501', null, 'lines are only added through the function');

select * from finish();
rollback;
