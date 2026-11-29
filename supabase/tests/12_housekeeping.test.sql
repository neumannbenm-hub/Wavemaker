-- Housekeeping tasks: idempotent apply, clean → room clean + inspection, inspection → inspected, skip rules.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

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
create function pg_temp.room(p text) returns uuid language sql as $$
  select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000005' and name = p $$;
grant execute on function pg_temp.room(text) to authenticated;

reset role;
create temp table plan as select jsonb_build_array(
  jsonb_build_object('key', 'dep:T-1', 'type', 'departure', 'unit_id', pg_temp.room('104'), 'window_start', (current_date + time '15:00') at time zone 'America/New_York',
    'window_end', (current_date + time '20:00') at time zone 'America/New_York', 'minutes', 40, 'rank', 900, 'title', 'Checkout clean · room 104'),
  jsonb_build_object('key', 'dep:T-2', 'type', 'departure', 'unit_id', pg_temp.room('103'), 'window_start', (current_date + time '15:00') at time zone 'America/New_York',
    'window_end', (current_date + time '20:00') at time zone 'America/New_York', 'minutes', 40, 'rank', 2000, 'title', 'Checkout clean · room 103')) as d;
grant select on plan to authenticated;

select is((select (app.apply_hk_tasks('d0000000-0000-4000-8000-000000000005', array[current_date], d) ->> 'created')::int from plan), 2, 'applying a plan creates its tasks');
select is((select app.apply_hk_tasks('d0000000-0000-4000-8000-000000000005', array[current_date], d) from plan),
  '{"created": 0, "updated": 0, "cancelled": 0}'::jsonb, 'applying the same plan again changes nothing');
select is((select (app.apply_hk_tasks('d0000000-0000-4000-8000-000000000005', array[current_date], jsonb_build_array(d -> 0)) ->> 'cancelled')::int from plan), 1,
  'a task no longer wanted is cancelled (never deleted)');

update public.jobs set assignee_person_id = 'b0000000-0000-4000-8000-000000000008', status = 'scheduled' where task_key = 'dep:T-1';
select pg_temp.login('attendant1@sample.test');
select throws_ok($$select public.skip_hk_task((select id from public.jobs where task_key = 'dep:T-2'), 'dnd')$$, null, null,
  'an attendant can''t skip someone else''s task');
reset role;
update public.units set hk_status = 'dirty' where id = pg_temp.room('104');
update public.jobs set status = 'in_progress' where task_key = 'dep:T-1';
select is((select hk_status from public.units where id = pg_temp.room('104')), 'in_progress', 'starting the clean marks the room in progress');
update public.jobs set status = 'completed' where task_key = 'dep:T-1';
select is((select hk_status from public.units where id = pg_temp.room('104')), 'clean', 'finishing the clean marks the room clean');
select is((select count(*)::int from public.jobs where task_key = 'dep:T-1:inspect' and kind = 'inspection' and status = 'unassigned'), 1,
  'and creates the inspection');
update public.jobs set status = 'completed' where task_key = 'dep:T-1:inspect';
select is((select hk_status from public.units where id = pg_temp.room('104')), 'inspected', 'a passed inspection marks the room inspected');
select is((select count(*)::int from public.room_status_history where unit_id = pg_temp.room('104') and source = 'rule'), 3, 'each step is in the room''s history');

select * from finish();
rollback;
