-- Time clocks: clocking in and out, one project timer at a time on a job or work order, only in categories
-- with the project clock on and only on your own work, automatic clock-in, clock-out and finishing stop
-- timers, charge rates hidden from field staff and set by the Owner, managers fix times with a reason
-- (audited, codes rejected), no direct writes, nothing hard-deleted.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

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
create function pg_temp.open_entries() returns bigint language sql security definer as $$
  select count(*) from public.time_entries where person_id = 'b0000000-0000-4000-8000-000000000005' and ended_at is null and archived_at is null;
$$;
create function pg_temp.open_shifts() returns bigint language sql security definer as $$
  select count(*) from public.shifts where person_id = 'b0000000-0000-4000-8000-000000000005' and ended_at is null and archived_at is null;
$$;
grant execute on function pg_temp.open_entries(), pg_temp.open_shifts() to authenticated;

reset role;
insert into public.items (id, type, title, property_id, category_id, owner_person_id, status, source, is_sample) values
  ('e3000000-0000-4000-8000-000000000001', 'work_order', 'Test: fix porch step', 'd0000000-0000-4000-8000-000000000002',
    (select id from public.work_categories where slug = 'maintenance'), 'b0000000-0000-4000-8000-000000000005', 'open', 'manual', true),
  ('e3000000-0000-4000-8000-000000000002', 'work_order', 'Test: wipe walls', 'd0000000-0000-4000-8000-000000000002',
    (select id from public.work_categories where slug = 'cleaning'), 'b0000000-0000-4000-8000-000000000005', 'open', 'manual', true),
  ('e3000000-0000-4000-8000-000000000003', 'work_order', 'Test: someone else''s', 'd0000000-0000-4000-8000-000000000002',
    (select id from public.work_categories where slug = 'maintenance'), 'b0000000-0000-4000-8000-000000000006', 'open', 'manual', true);
insert into public.jobs (id, kind, title, property_id, window_start, window_end, estimated_minutes, assignee_person_id, status, source, is_sample) values
  ('e3000000-0000-4000-8000-000000000010', 'maintenance', 'Test: replace smoke detector', 'd0000000-0000-4000-8000-000000000002',
    now(), now() + interval '3 hours', 60, 'b0000000-0000-4000-8000-000000000005', 'scheduled', 'manual', true);

select ok((select uses_time_clock from public.people where id = 'b0000000-0000-4000-8000-000000000005'), 'the maintenance tech uses the day clock');

select pg_temp.login('maintenance1@sample.test');
select public.clock_in();
select public.clock_in();
select is(pg_temp.open_shifts(), 1::bigint, 'clocking in twice leaves one open day');

select public.project_clock_start(null, 'e3000000-0000-4000-8000-000000000001');
select is(pg_temp.open_entries(), 1::bigint, 'starting the project clock on my work order opens one timer');
select is((select status from public.items where id = 'e3000000-0000-4000-8000-000000000001'), 'in_progress', 'and marks the work order in progress');

select public.project_clock_start('e3000000-0000-4000-8000-000000000010', null);
select is(pg_temp.open_entries(), 1::bigint, 'starting a job pauses the work order: one timer at a time');
select ok((select ended_at is not null from public.time_entries where item_id = 'e3000000-0000-4000-8000-000000000001' limit 1), 'the work order timer was stopped');

select throws_ok($$select public.project_clock_start(null, 'e3000000-0000-4000-8000-000000000002')$$, 'P0001', null,
  'no project clock in a category where it is off');
select throws_ok($$select public.project_clock_start(null, 'e3000000-0000-4000-8000-000000000003')$$, '42501', null,
  'no timing someone else''s work order');
select throws_ok($$select public.project_clock_start('e3000000-0000-4000-8000-000000000010', 'e3000000-0000-4000-8000-000000000001')$$, '22023', null,
  'one job or one work order, not both');

select public.clock_out();
select is(pg_temp.open_shifts() + pg_temp.open_entries(), 0::bigint, 'clocking out closes the day and stops the running timer');
select throws_ok($$select public.clock_out()$$, 'P0001', null, 'can''t clock out twice');

select public.project_clock_start(null, 'e3000000-0000-4000-8000-000000000001');
select is((select source from public.shifts where person_id = 'b0000000-0000-4000-8000-000000000005' and ended_at is null), 'auto',
  'starting a project while clocked out clocks you in (marked automatic)');
select public.project_clock_pause(null, 'e3000000-0000-4000-8000-000000000001');
select is(pg_temp.open_entries(), 0::bigint, 'pausing stops the timer');
select public.project_clock_start('e3000000-0000-4000-8000-000000000010', null);
select public.complete_job('e3000000-0000-4000-8000-000000000010');
select is(pg_temp.open_entries(), 0::bigint, 'finishing the job stops its timer');

select throws_ok($$insert into public.shifts (person_id, started_at) values ('b0000000-0000-4000-8000-000000000005', now())$$, '42501', null,
  'no writing shifts directly');
select is((select count(*) from public.bill_rates), 0::bigint, 'field staff can''t see charge rates');
select throws_ok($$select public.fix_clock_time('shift', (select id from public.shifts where person_id = 'b0000000-0000-4000-8000-000000000005' limit 1), now() - interval '9 hours', now(), 'forgot')$$,
  '42501', null, 'field staff can''t change times');

select pg_temp.login('owner@sample.test', 'aal2');
select is((select count(*) from public.bill_rates where archived_at is null), 1::bigint, 'the Owner sees the charge rates');
select throws_ok($$select public.fix_clock_time('shift', (select id from public.shifts where person_id = 'b0000000-0000-4000-8000-000000000005' and ended_at is null), now() - interval '2 hours', now(), '')$$,
  '22023', null, 'a change needs a reason');
select public.fix_clock_time('shift', (select id from public.shifts where person_id = 'b0000000-0000-4000-8000-000000000005' and ended_at is null),
  now() - interval '8 hours', now() - interval '30 minutes', 'Forgot to clock out');
select ok(exists (select 1 from public.audit_log where table_name = 'shifts' and action = 'update'), 'the fix is in the audit log');
select throws_ok($$select public.fix_clock_time('shift', (select id from public.shifts where person_id = 'b0000000-0000-4000-8000-000000000005' order by started_at desc limit 1), now() - interval '8 hours', now() - interval '1 hour', 'Left the door code 4412 on the van')$$,
  'P0003', null, 'access codes are rejected in the reason');

reset role;
select throws_ok($$delete from public.shifts$$, null, null, 'shifts are never hard-deleted');

select * from finish();
rollback;
