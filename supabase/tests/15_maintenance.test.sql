-- Maintenance: preventive plans make one work order per due date, work orders take hotel rooms
-- out of order and back to dirty, repairs flag equipment, references stay within a property,
-- and maintenance staff work only their own property's work orders.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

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
create function pg_temp.room(p_name text) returns uuid language sql as $$
  select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000005' and name = p_name;
$$;
create function pg_temp.status(p_name text) returns text language sql as $$
  select hk_status from public.units where id = pg_temp.room(p_name);
$$;

reset role;
-- Preventive plans: the PTAC filter (due in 5 days, made 7 days ahead) is due; the ice machine (60 days) is not.
select is(app.generate_maintenance(current_date), 1, 'one due plan makes one work order');
select ok((select title like 'Clean PTAC filter · room 101%' from public.items where pm_plan_id = 'f3000000-0000-4000-8000-000000000001'),
  'the work order names the task, the room and the equipment');
select is(app.generate_maintenance(current_date), 0, 'running again makes nothing new');
select is((select next_due_on from public.maintenance_plans where id = 'f3000000-0000-4000-8000-000000000001'), (current_date + 5 + interval '3 months')::date,
  'the plan moves to its next due date');
update public.maintenance_plans set next_due_on = current_date - 200 where id = 'f3000000-0000-4000-8000-000000000002';
select is(app.generate_maintenance(current_date), 1, 'a plan that fell behind gets one work order, not one per missed date');
select ok((select next_due_on >= current_date from public.maintenance_plans where id = 'f3000000-0000-4000-8000-000000000002'), 'and jumps to a future date');

-- A preventive work order that takes the room out only does so once work starts.
update public.units set hk_status = 'clean' where id = pg_temp.room('101');
update public.items set blocks_room = true where pm_plan_id = 'f3000000-0000-4000-8000-000000000001';
select is(pg_temp.status('101'), 'clean', 'planned work doesn''t take the room out before it starts');
update public.items set status = 'in_progress' where pm_plan_id = 'f3000000-0000-4000-8000-000000000001';
select is(pg_temp.status('101'), 'out_of_order', 'once started, the room is out of order');
select isnt((select started_at from public.items where pm_plan_id = 'f3000000-0000-4000-8000-000000000001'), null, 'and the start time is recorded');
update public.items set status = 'done' where pm_plan_id = 'f3000000-0000-4000-8000-000000000001';
select is(pg_temp.status('101'), 'dirty', 'when it''s done the room goes back to dirty (it needs a clean)');
select ok(exists (select 1 from public.room_status_history where unit_id = pg_temp.room('101') and to_status = 'dirty' and source = 'rule' and note like '%needs a clean%'),
  'and the room history says why');

-- Two repairs on one room: it returns only when both are done.
insert into public.items (id, type, title, property_id, unit_id, blocks_room, is_sample) values
  ('f4000000-0000-4000-8000-000000000001', 'work_order', 'Room 102: leak', 'd0000000-0000-4000-8000-000000000005', pg_temp.room('102'), true, true),
  ('f4000000-0000-4000-8000-000000000002', 'work_order', 'Room 102: outlet', 'd0000000-0000-4000-8000-000000000005', pg_temp.room('102'), true, true);
select is(pg_temp.status('102'), 'out_of_order', 'a repair that takes the room out puts it out of order straight away');
update public.items set status = 'done' where id = 'f4000000-0000-4000-8000-000000000001';
select is(pg_temp.status('102'), 'out_of_order', 'it stays out while another repair is open');
update public.items set status = 'cancelled' where id = 'f4000000-0000-4000-8000-000000000002';
select is(pg_temp.status('102'), 'dirty', 'and returns when the last one is closed');

-- Equipment: a repair flags it; done, it's working again.
insert into public.items (id, type, title, property_id, asset_id, is_sample) values
  ('f4000000-0000-4000-8000-000000000003', 'work_order', 'Water heater: no hot water', 'd0000000-0000-4000-8000-000000000005', 'f2000000-0000-4000-8000-000000000002', true);
select is((select status from public.assets where id = 'f2000000-0000-4000-8000-000000000002'), 'needs_repair', 'a repair marks the equipment as needing repair');
update public.items set status = 'done', labor_minutes = 90, cost = 240 where id = 'f4000000-0000-4000-8000-000000000003';
select is((select status from public.assets where id = 'f2000000-0000-4000-8000-000000000002'), 'in_service', 'and it''s working again when the repair is done');

select throws_ok($$insert into public.items (type, title, property_id, unit_id) values ('work_order', 'x', 'd0000000-0000-4000-8000-000000000002',
  (select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000005' and name = '101'))$$, '23514', null,
  'a work order can''t point at a room of another property');
select throws_ok($$update public.items set completion_note = 'Reset the keypad, new door code is 7731' where id = 'f4000000-0000-4000-8000-000000000003'$$,
  'P0003', null, 'access codes are rejected in completion notes');

-- Maintenance staff: their property's work orders and equipment, nothing else.
insert into public.items (id, type, title, property_id, is_sample) values
  ('f4000000-0000-4000-8000-000000000004', 'work_order', 'Dune House: deck board loose', 'd0000000-0000-4000-8000-000000000002', true);
select pg_temp.login('maintenance1@sample.test');
select is((select count(*)::int from public.items where type = 'work_order'), 1, 'a maintenance tech sees only their property''s work orders');
select lives_ok($$update public.items set status = 'in_progress' where id = 'f4000000-0000-4000-8000-000000000004'$$, 'and can work them');
select is((select status from public.items where id = 'f4000000-0000-4000-8000-000000000004'), 'in_progress', '(the change is saved)');
select lives_ok($$insert into public.assets (property_id, name, kind) values ('d0000000-0000-4000-8000-000000000002', 'Hot tub heater', 'pool')$$,
  'they can add equipment at their property');
select throws_ok($$insert into public.assets (property_id, name, kind) values ('d0000000-0000-4000-8000-000000000005', 'x', 'other')$$, '42501', null,
  'but not at another one');
select throws_ok($$insert into public.maintenance_plans (property_id, title, every_count, every_unit, next_due_on) values ('d0000000-0000-4000-8000-000000000002', 'x', 1, 'month', current_date)$$,
  '42501', null, 'maintenance schedules are set by managers');
select pg_temp.login('cleaner1@sample.test');
select throws_ok($$select public.generate_maintenance_now('d0000000-0000-4000-8000-000000000001')$$, '42501', null, 'only managers run plans on demand');

select * from finish();
rollback;
