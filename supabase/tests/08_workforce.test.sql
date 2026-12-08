-- Workforce: pay is Owner-only (plus your own rates), payroll is frozen on approval,
-- coverage gaps and hiring suggestions are scoped to the areas you manage.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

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
insert into public.coverage_days (property_group_id, day, demand_minutes, available_minutes, capacity_minutes, gap_minutes, is_gap, is_sample) values
  ('c0000000-0000-4000-8000-000000000001', current_date + 1, 600, 120, 100, 500, true, true),
  ('c0000000-0000-4000-8000-000000000002', current_date + 1, 300, 0, 0, 300, true, true)
on conflict (property_group_id, day) do update set is_gap = true;
insert into public.pay_periods (id, starts_on, ends_on, is_sample) values ('f0000000-0000-4000-8000-000000000001', '2026-11-30', '2026-12-13', true);

-- Cleaner: only the rate that names them; no payroll; no coverage.
select pg_temp.login('cleaner1@sample.test');
select is((select count(*)::int from public.pay_rates), 1, 'a cleaner sees only the pay rate that names them');
select is((select count(*)::int from public.pay_periods), 0, 'a cleaner cannot see pay periods');
select is((select count(*)::int from public.coverage_days), 0, 'a cleaner cannot see coverage gaps');
select throws_ok($$insert into public.pay_rates (basis, amount) values ('hourly', 99)$$, '42501', null, 'a cleaner cannot add pay rates');
select throws_ok($$select public.approve_pay_period('f0000000-0000-4000-8000-000000000001', '[]')$$, '42501', null, 'a cleaner cannot approve payroll');

-- Housekeeping lead (rentals): sees rental gaps, not hotel gaps; no pay.
select pg_temp.login('hk.lead@sample.test');
select is((select count(distinct property_group_id)::int from public.coverage_days), 1, 'the housekeeping lead sees only their area''s gaps');
select is((select count(*)::int from public.pay_rates), 0, 'the housekeeping lead cannot see pay rates');
select is((select count(*)::int from public.labor_standards where property_id is null), 2, 'managers can read labor standards');
select throws_ok($$insert into public.labor_standards (job_kind, minutes) values ('inspection', 45)$$, '42501', null, 'only the Owner edits labor standards');
select lives_ok($$insert into public.hiring_needs (property_group_id, skill, source) values ('c0000000-0000-4000-8000-000000000001', 'cleaning', 'decision')$$,
  'a manager can record a hiring need for their area');
select throws_ok($$insert into public.hiring_needs (property_group_id, skill, source) values ('c0000000-0000-4000-8000-000000000002', 'cleaning', 'decision')$$,
  '42501', null, 'but not for an area they don''t manage');

-- Owner (with two-step verification): everything; approval freezes the period.
select pg_temp.login('owner@sample.test', 'aal2');
select is((select count(*)::int from public.pay_rates), 5, 'the Owner sees every pay rate');
select lives_ok($$select public.approve_pay_period('f0000000-0000-4000-8000-000000000001',
  '[{"person_id": "b0000000-0000-4000-8000-000000000004", "jobs": 2, "minutes": 300, "amount": 205, "job_ids": []},
    {"person_id": "b0000000-0000-4000-8000-000000000005", "jobs": 1, "minutes": 480, "amount": 256, "job_ids": [],
     "pay_basis": "day_clock", "shift_ids": ["f1000000-0000-4000-8000-000000000001"]}]')$$, 'the Owner approves payroll');
select is((select amount from public.payroll_lines where person_id = 'b0000000-0000-4000-8000-000000000004'), 205.00::numeric, 'the approved line is stored');
select is((select pay_basis from public.payroll_lines where person_id = 'b0000000-0000-4000-8000-000000000004'), 'jobs', 'lines are paid per job unless told otherwise');
select is((select array[pay_basis, shift_ids[1]::text] from public.payroll_lines where person_id = 'b0000000-0000-4000-8000-000000000005'),
  array['day_clock', 'f1000000-0000-4000-8000-000000000001'], 'a day-clock line stores its basis and the shifts it froze');
select throws_ok($$select public.approve_pay_period('f0000000-0000-4000-8000-000000000001', '[]')$$, 'P0001', null, 'an approved period cannot be approved again');
update public.pay_periods set ends_on = '2026-12-31' where id = 'f0000000-0000-4000-8000-000000000001';
select is((select ends_on from public.pay_periods where id = 'f0000000-0000-4000-8000-000000000001'), '2026-12-13'::date, 'an approved period cannot be edited');

select * from finish();
rollback;
