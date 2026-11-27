-- Decisions: routed to the Owner by default, answered only by the right
-- person, never twice, deduplicated, and fully recorded.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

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

select pg_temp.login('hk.lead@sample.test');
create temp table d_ids (id uuid);
grant all on d_ids to authenticated;
insert into d_ids select public.request_decision('schedule_conflict', 'Sample conflict', 'ctx', 'rec',
  '[{"id":"keep","label":"Keep"},{"id":"unassign","label":"Unassign"}]'::jsonb, 'job', null,
  'd0000000-0000-4000-8000-000000000001', 'normal', null, '[]'::jsonb, 'test:dedupe', null);

reset role;
select is((select assigned_person from public.decisions where id = (select id from d_ids)), 'b0000000-0000-4000-8000-000000000001'::uuid,
  'decisions go to the Owner by default');
select is((select event from public.decision_events where decision_id = (select id from d_ids)), 'requested', 'the request is recorded');

select pg_temp.login('hk.lead@sample.test');
select is(public.request_decision('schedule_conflict', 'Sample conflict again', '', '', '[]'::jsonb, 'job', null,
  'd0000000-0000-4000-8000-000000000001', 'normal', null, '[]'::jsonb, 'test:dedupe', null), (select id from d_ids),
  'the same open situation does not create a second decision');
select throws_ok($$select public.answer_decision((select id from d_ids), '{"option":"keep"}'::jsonb)$$, '42501', null,
  'someone it is not assigned to cannot answer');
select is((select count(*)::int from public.decisions where id = (select id from d_ids)), 1, 'the housekeeping lead can still see it on the record');

select pg_temp.login('cleaner1@sample.test');
select is((select count(*)::int from public.decisions where id = (select id from d_ids)), 0, 'a cleaner cannot see it');
select throws_ok($$select public.request_decision('x', 'y', '', '', '[]'::jsonb, 'job', null, 'd0000000-0000-4000-8000-000000000004', 'normal', null, '[]'::jsonb, null, null)$$,
  '42501', null, 'nobody can raise a decision for a property they have no role at');

select pg_temp.login('owner@sample.test', 'aal2');
select lives_ok($$select public.answer_decision((select id from d_ids), '{"option":"keep"}'::jsonb)$$, 'the Owner answers');
select throws_ok($$select public.answer_decision((select id from d_ids), '{"option":"unassign"}'::jsonb)$$, 'P0001', null, 'a decision cannot be answered twice');
reset role;
select ok(exists (select 1 from public.audit_log where table_name = 'decisions' and action = 'update' and after ->> 'status' = 'answered'),
  'the answer is in the audit log');

select * from finish();
rollback;
