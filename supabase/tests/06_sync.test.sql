-- Reservation sync and turnover reconciliation: idempotent, worker-only.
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

select is(app.upsert_reservations('ownerrez', '[
  {"external_id":"T-1","property_id":"d0000000-0000-4000-8000-000000000001","check_in":"2026-12-01","check_out":"2026-12-04","status":"booked","guest_name":"Sample A","guest_count":2},
  {"external_id":"T-2","property_id":"d0000000-0000-4000-8000-000000000001","check_in":"2026-12-04","check_out":"2026-12-06","status":"booked","guest_name":"Sample B","guest_count":2}
]'::jsonb), '{"inserted": 2, "changed": 0}'::jsonb, 'new reservations are inserted');
select is(app.upsert_reservations('ownerrez', '[
  {"external_id":"T-1","property_id":"d0000000-0000-4000-8000-000000000001","check_in":"2026-12-01","check_out":"2026-12-04","status":"booked","guest_name":"Sample A","guest_count":2}
]'::jsonb), '{"inserted": 0, "changed": 0}'::jsonb, 'the same data twice changes nothing');
select is((select count(*)::int from public.external_refs where system = 'ownerrez' and external_id in ('T-1', 'T-2')), 2, 'external refs recorded once each');

select is((app.apply_turnovers('d0000000-0000-4000-8000-000000000001', jsonb_build_array(jsonb_build_object(
  'reservation_out_id', (select id from public.reservations where external_id = 'T-1'),
  'reservation_in_id', (select id from public.reservations where external_id = 'T-2'),
  'window_start', '2026-12-04T16:00:00Z', 'window_end', '2026-12-04T21:00:00Z', 'estimated_minutes', 180)), '2026-12-01') ->> 'created')::int,
  1, 'a turnover is created');
select is((app.apply_turnovers('d0000000-0000-4000-8000-000000000001', jsonb_build_array(jsonb_build_object(
  'reservation_out_id', (select id from public.reservations where external_id = 'T-1'),
  'reservation_in_id', (select id from public.reservations where external_id = 'T-2'),
  'window_start', '2026-12-04T16:00:00Z', 'window_end', '2026-12-04T21:00:00Z', 'estimated_minutes', 180)), '2026-12-01') ->> 'created')::int,
  0, 'applying the same turnovers again creates nothing');
update public.jobs set assignee_person_id = 'b0000000-0000-4000-8000-000000000004', status = 'scheduled'
  where reservation_out_id = (select id from public.reservations where external_id = 'T-1');
select is(jsonb_array_length(app.apply_turnovers('d0000000-0000-4000-8000-000000000001', '[]'::jsonb, '2026-12-01') -> 'moved'), 1,
  'a cancelled stay cancels its turnover and reports the assigned cleaner');
select is((select status from public.jobs where reservation_out_id = (select id from public.reservations where external_id = 'T-1')),
  'cancelled', 'the turnover is cancelled, not deleted');

select pg_temp.login('owner@sample.test', 'aal2');
select throws_ok($$select app.upsert_reservations('ownerrez', '[]'::jsonb)$$, '42501', null, 'signed-in users cannot run the sync functions');
select throws_ok($$insert into public.reservations (property_id, system, external_id, check_in, check_out, status) values ('d0000000-0000-4000-8000-000000000001', 'ownerrez', 'X', '2026-12-01', '2026-12-02', 'booked')$$,
  '42501', null, 'signed-in users cannot write the reservations mirror');

select * from finish();
rollback;
