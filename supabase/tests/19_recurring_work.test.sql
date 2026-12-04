-- Recurring work: a hotel deep clean rotates through the rooms (never-cleaned and vacant first, each due date
-- once), lands on the room's task list with the deep-clean checklist, and the cleaning planner leaves it alone;
-- a rental deep clean moves to the first night nobody is staying; other repeating jobs use their category;
-- only managers set schedules.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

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

reset role;
-- Keep the existing sample maintenance plans out of these counts.
update public.maintenance_plans set active = false where is_sample;
update public.hotel_settings set inspection_rate = 0, inspect_arrivals = false where property_id = 'd0000000-0000-4000-8000-000000000005';

-- Hotel: deep clean 3 rooms every week. Room 101 has a guest on the due date.
insert into public.reservations (system, external_id, property_id, unit_id, check_in, check_out, status, is_sample)
values ('mews', 'TEST-DEEP-101', 'd0000000-0000-4000-8000-000000000005',
  (select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000005' and name = '101'), current_date + 1, current_date + 4, 'booked', true);
insert into public.maintenance_plans (id, property_id, title, work_type, every_count, every_unit, next_due_on, lead_days, rooms_per_run, is_sample)
values ('e3000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000005', 'Deep clean', 'deep_clean', 1, 'week', current_date + 2, 7, 3, true);

select is(app.generate_maintenance(current_date), 3, 'a rotation of 3 rooms makes 3 deep cleans');
select is((select count(*)::int from public.jobs where plan_id = 'e3000000-0000-4000-8000-000000000001' and kind = 'hk_room' and task_type = 'deep_clean' and source = 'recurring'), 3,
  'they are hotel room tasks of type deep clean');
select ok(not exists (select 1 from public.jobs j join public.units u on u.id = j.unit_id where j.plan_id = 'e3000000-0000-4000-8000-000000000001' and u.name = '101'),
  'a room with a guest staying is skipped while others are free');
select is((select next_due_on from public.maintenance_plans where id = 'e3000000-0000-4000-8000-000000000001'), current_date + 9, 'the plan moves on a week');

-- The next run picks rooms that haven't had one: no room twice until the rest have had theirs.
update public.jobs set status = 'completed', checked_out_at = now() where plan_id = 'e3000000-0000-4000-8000-000000000001';
update public.maintenance_plans set next_due_on = current_date + 1 where id = 'e3000000-0000-4000-8000-000000000001';
select is(app.generate_maintenance(current_date), 3, 'the next due date makes the next 3');
select is((select count(distinct unit_id)::int from public.jobs where plan_id = 'e3000000-0000-4000-8000-000000000001'), 6, 'all different rooms');
select is(app.make_plan_jobs((select p from public.maintenance_plans p where id = 'e3000000-0000-4000-8000-000000000001'), current_date + 1), 0,
  'the same due date never makes jobs twice');

-- The cleaning planner (checkout and stayover tasks) never cancels a deep clean.
select app.apply_hk_tasks('d0000000-0000-4000-8000-000000000005', array[current_date + 1, current_date + 2], '[]'::jsonb);
select is((select count(*)::int from public.jobs where plan_id = 'e3000000-0000-4000-8000-000000000001' and status = 'cancelled'), 0,
  'the cleaning planner leaves deep cleans alone');

-- It uses the deep-clean checklist.
create temp table run as select public.start_checklist((select id from public.jobs where plan_id = 'e3000000-0000-4000-8000-000000000001' and status = 'unassigned' limit 1)) as id;
select is((select t.name from public.checklist_runs r join public.checklist_templates t on t.id = r.template_id where r.id = (select id from run)),
  'Hotel room: deep clean', 'a hotel deep clean uses the deep-clean checklist');

-- Rental: the deep clean goes to the first night nobody is staying.
insert into public.reservations (system, external_id, property_id, unit_id, check_in, check_out, status, is_sample)
values ('ownerrez', 'TEST-DEEP-LAKE', 'd0000000-0000-4000-8000-000000000001',
  (select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000001'), current_date + 3, current_date + 5, 'booked', true);
insert into public.maintenance_plans (id, property_id, title, work_type, every_count, every_unit, next_due_on, lead_days, estimated_minutes, is_sample)
values ('e3000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'Deep clean', 'deep_clean', 3, 'month', current_date + 3, 7, 300, true);
select is(app.generate_maintenance(current_date), 1, 'a rental deep clean makes one job');
select is((select (window_start at time zone 'America/Detroit')::date from public.jobs where plan_id = 'e3000000-0000-4000-8000-000000000002'), current_date + 5,
  'on the first day with no guest staying');
select is((select kind || ' · ' || task_type || ' · ' || estimated_minutes from public.jobs where plan_id = 'e3000000-0000-4000-8000-000000000002'), 'other · deep_clean · 300',
  'as a deep-clean job with the planned time');

-- Any other repeating job, in its work category, on the due date.
insert into public.maintenance_plans (id, property_id, title, work_type, category_id, every_count, every_unit, next_due_on, lead_days, assignee_person_id, is_sample)
values ('e3000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000002', 'Mow and edge', 'job', (select id from public.work_categories where slug = 'landscaping'),
  2, 'week', current_date + 1, 3, 'b0000000-0000-4000-8000-000000000006', true);
select is(app.generate_maintenance(current_date), 1, 'a repeating landscaping job is made');
select is((select c.slug || ' · ' || j.status from public.jobs j join public.work_categories c on c.id = j.category_id where j.plan_id = 'e3000000-0000-4000-8000-000000000003'),
  'landscaping · scheduled', 'in its category, already assigned to the chosen person');

-- Only managers set schedules.
select pg_temp.login('attendant1@sample.test');
select throws_ok($$insert into public.maintenance_plans (property_id, title, work_type, every_count, every_unit, next_due_on) values ('d0000000-0000-4000-8000-000000000005', 'x', 'deep_clean', 1, 'week', current_date)$$,
  '42501', null, 'room attendants can''t add schedules');
select pg_temp.login('owner@sample.test', 'aal2');
select lives_ok($$insert into public.maintenance_plans (property_id, title, work_type, rooms_per_run, every_count, every_unit, next_due_on) values ('d0000000-0000-4000-8000-000000000005', 'Deep clean (test)', 'deep_clean', 2, 1, 'week', current_date + 30)$$,
  'the Owner adds a deep-clean rotation');

select * from finish();
rollback;
