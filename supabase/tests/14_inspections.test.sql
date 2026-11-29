-- Inspections and QC: spot-check rules, weighted scoring with a pass mark, critical items,
-- failed rooms go back to dirty with a re-clean of exactly the failed items, "work order"
-- items open one, used checklist versions are frozen, and results are visible to the right people.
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

-- Mark the inspection items: everything passes except the labels given.
create function pg_temp.mark(p_job uuid, p_fail text[]) returns void language sql as $$
  update public.checklist_run_items ri set checked = true,
    value = case when ti.label = any (p_fail) then 'fail' else 'pass' end
  from public.checklist_template_items ti, public.checklist_runs r
  where ti.id = ri.template_item_id and r.id = ri.run_id and r.job_id = p_job;
$$;

create function pg_temp.room(p_name text) returns uuid language sql as $$
  select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000005' and name = p_name;
$$;
create function pg_temp.inspection_of(p_job uuid) returns uuid language sql as $$
  select id from public.jobs where parent_job_id = p_job and task_type = 'inspection';
$$;

reset role;
insert into public.jobs (id, kind, task_type, task_key, title, property_id, unit_id, window_start, window_end, estimated_minutes, priority_rank, assignee_person_id, status, source, is_sample) values
  ('e0000000-0000-4000-8000-0000000000e1', 'hk_room', 'departure', 'qc:dep:103', 'Checkout clean · room 103', 'd0000000-0000-4000-8000-000000000005',
   pg_temp.room('103'), now(), now() + interval '4 hours', 30, 5000, 'b0000000-0000-4000-8000-000000000008', 'scheduled', 'generated', true),
  ('e0000000-0000-4000-8000-0000000000e2', 'hk_room', 'stayover', 'qc:stay:104', 'Stayover · room 104', 'd0000000-0000-4000-8000-000000000005',
   pg_temp.room('104'), now(), now() + interval '4 hours', 15, 5000, 'b0000000-0000-4000-8000-000000000008', 'scheduled', 'generated', true),
  ('e0000000-0000-4000-8000-0000000000e3', 'hk_room', 'departure', 'qc:dep:201', 'Checkout clean · room 201', 'd0000000-0000-4000-8000-000000000005',
   pg_temp.room('201'), now(), now() + interval '4 hours', 30, 1000, 'b0000000-0000-4000-8000-000000000008', 'scheduled', 'generated', true);

-- Spot checks: at 100% every clean is inspected.
update public.jobs set status = 'completed' where id = 'e0000000-0000-4000-8000-0000000000e1';
select isnt(pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e1'), null, 'a finished clean creates an inspection (spot-check rate 100%)');

-- At 0%, an ordinary clean is not inspected, but a room with an arrival today is.
update public.hotel_settings set inspection_rate = 0 where property_id = 'd0000000-0000-4000-8000-000000000005';
update public.jobs set status = 'completed' where id = 'e0000000-0000-4000-8000-0000000000e2';
select is(pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e2'), null, 'at 0% an ordinary clean is not inspected');
update public.jobs set status = 'completed' where id = 'e0000000-0000-4000-8000-0000000000e3';
select isnt(pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e3'), null, 'a room with an arrival is always inspected');

-- Only supervisors take inspections.
select pg_temp.login('attendant1@sample.test');
select throws_ok(format('select public.take_inspection(%L)', pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e1')), '42501', null,
  'a room attendant cannot take an inspection');
select pg_temp.login('owner@sample.test', 'aal2');
select lives_ok(format('select public.take_inspection(%L)', pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e1')), 'a supervisor takes the inspection');
select isnt(public.start_checklist(pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e1')), null, 'the inspector starts the checklist');
select is((select t.name from public.checklist_runs r join public.checklist_templates t on t.id = r.template_id where r.job_id = pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e1')),
  'Hotel room: inspection', 'the inspection uses the inspection checklist');

-- Room 103: floors and fixtures fail. Weights 3+2+1+1+1+1 = 9; 7 of 9 = 77.8 < 90.
reset role;
select pg_temp.mark(pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e1'), array['Floors clean', 'Fixtures and lights working']);
update public.jobs set status = 'completed', checked_out_at = now() where id = pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e1');
select is((select score from public.inspections where cleaned_job_id = 'e0000000-0000-4000-8000-0000000000e1'), 77.8::numeric, 'the score is weighted (7 of 9 points)');
select is((select passed from public.inspections where cleaned_job_id = 'e0000000-0000-4000-8000-0000000000e1'), false, 'below the pass mark, the inspection fails');
select is((select hk_status from public.units where id = pg_temp.room('103')), 'dirty', 'a failed room goes back to dirty');
select is((select assignee_person_id from public.jobs where parent_job_id = 'e0000000-0000-4000-8000-0000000000e1' and task_type = 'reclean'),
  'b0000000-0000-4000-8000-000000000008'::uuid, 'the re-clean goes to whoever cleaned the room');
select is((select notes from public.jobs where parent_job_id = 'e0000000-0000-4000-8000-0000000000e1' and task_type = 'reclean'),
  'Failed: Floors clean', 'the re-clean lists the failed cleaning items (not the maintenance one)');
select is((select count(*)::int from public.checklist_run_items ri join public.checklist_runs r on r.id = ri.run_id
  join public.jobs j on j.id = r.job_id where j.parent_job_id = 'e0000000-0000-4000-8000-0000000000e1' and j.task_type = 'reclean'), 1,
  'the re-clean''s checklist is just the failed item');
select is((select type from public.items where title = 'Room 103: Fixtures and lights working'), 'work_order', 'a failed "work order" item opens a work order');
select is((select array_length(work_order_ids, 1) from public.inspections where cleaned_job_id = 'e0000000-0000-4000-8000-0000000000e1'), 1,
  'and the inspection links to it');

-- The re-clean is always inspected, even at 0%.
update public.jobs set status = 'completed' where parent_job_id = 'e0000000-0000-4000-8000-0000000000e1' and task_type = 'reclean';
select isnt((select id from public.jobs where task_type = 'inspection' and parent_job_id =
  (select id from public.jobs where parent_job_id = 'e0000000-0000-4000-8000-0000000000e1' and task_type = 'reclean')), null, 'a re-clean is always inspected');

-- Room 201: only the bathroom (critical) fails. 6 of 9 = 66.7, above a pass mark of 60, but critical fails it.
update public.hotel_settings set inspection_pass_score = 60 where property_id = 'd0000000-0000-4000-8000-000000000005';
update public.jobs set assignee_person_id = 'b0000000-0000-4000-8000-000000000001', status = 'scheduled' where id = pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e3');
select pg_temp.login('owner@sample.test', 'aal2');
select isnt(public.start_checklist(pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e3')), null, 'a supervisor can start an inspection assigned to them');
reset role;
select pg_temp.mark(pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e3'), array['Bathroom spotless']);
update public.jobs set status = 'completed' where id = pg_temp.inspection_of('e0000000-0000-4000-8000-0000000000e3');
select ok((select not passed and critical_failed from public.inspections where cleaned_job_id = 'e0000000-0000-4000-8000-0000000000e3'),
  'a critical item fails the room whatever the score');

-- Used checklist versions are frozen; a new version copies it and retires the old one.
select pg_temp.login('owner@sample.test', 'aal2');
select throws_ok($$update public.checklist_template_items set weight = 5 where label = 'Floors clean'
  and template_id = (select id from public.checklist_templates where name = 'Hotel room: inspection' and property_id is null and archived_at is null)$$,
  'P0001', null, 'a checklist version that has been used cannot be edited');
select lives_ok($$select public.new_checklist_version((select id from public.checklist_templates where name = 'Hotel room: inspection' and property_id is null and archived_at is null))$$,
  'the Owner starts a new version');
select is((select version from public.checklist_templates where name = 'Hotel room: inspection' and property_id is null and archived_at is null), 2,
  'the new version is the live one');
select is((select count(*)::int from public.checklist_template_items i join public.checklist_templates t on t.id = i.template_id
  where t.name = 'Hotel room: inspection' and t.property_id is null and t.archived_at is null), 6, 'with all the items copied');

-- Who sees results: the attendant sees their own; other staff see none.
select pg_temp.login('attendant1@sample.test');
select is((select count(*)::int from public.inspections), 2, 'the attendant sees the inspections of their rooms');
select pg_temp.login('cleaner1@sample.test');
select is((select count(*)::int from public.inspections), 0, 'other staff cannot see inspections');
select throws_ok($$insert into public.inspections (job_id, property_id, score, pass_score, passed) values (gen_random_uuid(), 'd0000000-0000-4000-8000-000000000005', 100, 90, true)$$,
  '42501', null, 'nobody writes inspection results directly');

select * from finish();
rollback;
