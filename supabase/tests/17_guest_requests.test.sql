-- Guest requests: logging routes them (housekeeping → that room's attendant today; maintenance → a
-- work order whose closing closes the request), due times follow the type, only the right people
-- change them, codes are rejected, and the go-live checklist is managers only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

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
create function pg_temp.type(p_name text) returns uuid language sql as $$
  select id from public.guest_request_types where name = p_name and property_id is null;
$$;
grant execute on function pg_temp.room(text), pg_temp.type(text) to authenticated;

reset role;
-- The attendant has room 101 today.
insert into public.jobs (kind, task_type, task_key, title, property_id, unit_id, window_start, window_end, estimated_minutes, assignee_person_id, status, source, is_sample)
values ('hk_room', 'stayover', 'gr:stay:101', 'Stayover · room 101', 'd0000000-0000-4000-8000-000000000005', pg_temp.room('101'), now(), now() + interval '2 hours', 15,
        'b0000000-0000-4000-8000-000000000008', 'scheduled', 'generated', true);
create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;

select pg_temp.login('owner@sample.test', 'aal2');
insert into ids values ('towels', public.log_guest_request(pg_temp.room('101'), pg_temp.type('Extra towels'), 'Two bath towels', 'phone'));
select is((select assignee_person_id from public.guest_requests where id = (select id from ids where k = 'towels')), 'b0000000-0000-4000-8000-000000000008'::uuid,
  'a housekeeping request goes to the attendant who has the room today');
select ok((select due_at between now() + interval '19 minutes' and now() + interval '21 minutes' from public.guest_requests where id = (select id from ids where k = 'towels')),
  'it is due by the type''s time (20 minutes)');
insert into ids values ('ac', public.log_guest_request(pg_temp.room('102'), pg_temp.type('Room too hot or cold'), 'AC blowing warm', 'front_desk', true));
select is((select i.type from public.items i join public.guest_requests g on g.work_order_id = i.id where g.id = (select id from ids where k = 'ac')), 'work_order',
  'a maintenance request opens a work order on the room');
select is((select i.priority from public.items i join public.guest_requests g on g.work_order_id = i.id where g.id = (select id from ids where k = 'ac')), 'urgent',
  'an urgent one is an urgent work order');
select ok((select due_at <= now() + interval '15 minutes' from public.guest_requests where id = (select id from ids where k = 'ac')), 'and is due within 15 minutes');
select throws_ok($$select public.log_guest_request(pg_temp.room('103'), pg_temp.type('Other'), 'Guest says the door code is 4412')$$, 'P0003', null,
  'access codes are rejected in request details');

-- The attendant finishes their request; another attendant's is off limits.
select pg_temp.login('attendant1@sample.test');
select lives_ok(format('select public.set_guest_request_status(%L, %L)', (select id from ids where k = 'towels'), 'done'), 'the attendant marks their request done');
reset role;
select ok((select status = 'done' and done_at is not null and done_by = 'b0000000-0000-4000-8000-000000000008' from public.guest_requests where id = (select id from ids where k = 'towels')),
  'and it records who and when');
select pg_temp.login('attendant1@sample.test');
select throws_ok(format('select public.set_guest_request_status(%L, %L)', (select id from ids where k = 'ac'), 'cancelled'), '42501', null,
  'only a supervisor cancels a request');
select is((select count(*)::int from public.guest_requests), 2, 'hotel staff see the hotel''s requests');
select throws_ok($$insert into public.guest_requests (property_id, unit_id, type_id, routes_to, due_at) values ('d0000000-0000-4000-8000-000000000005', pg_temp.room('101'), pg_temp.type('Other'), 'front_desk', now())$$,
  '42501', null, 'requests are only logged through the routing function');

-- Closing the work order closes the request.
reset role;
update public.items set status = 'done', completion_note = 'Reset the thermostat.' where id = (select work_order_id from public.guest_requests where id = (select id from ids where k = 'ac'));
select is((select status from public.guest_requests where id = (select id from ids where k = 'ac')), 'done', 'finishing the work order finishes the request');

-- Other hotels' staff see nothing; the go-live checklist is managers only.
select pg_temp.login('cleaner1@sample.test');
select is((select count(*)::int from public.guest_requests), 0, 'staff of other properties see no requests');
select throws_ok($$insert into public.rollout_steps (property_id, step_key) values ('d0000000-0000-4000-8000-000000000005', 'staff_trained')$$, '42501', null,
  'only managers tick go-live steps');
select pg_temp.login('owner@sample.test', 'aal2');
select lives_ok($$insert into public.rollout_steps (property_id, step_key, done_at, done_by) values ('d0000000-0000-4000-8000-000000000005', 'staff_trained', now(), app.current_person_id())$$,
  'the Owner ticks a go-live step');

select * from finish();
rollback;
