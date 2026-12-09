-- Hotel staff app: time on task, finish rules, checklist choice, problems → work orders, lost & found.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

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
insert into public.jobs (id, kind, task_type, task_key, title, property_id, unit_id, window_start, window_end, estimated_minutes, assignee_person_id, status, source, is_sample) values
  ('e0000000-0000-4000-8000-0000000000d1', 'hk_room', 'departure', 'test:dep:1', 'Checkout clean · room 101', 'd0000000-0000-4000-8000-000000000005',
   (select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000005' and name = '101'), now(), now() + interval '4 hours', 35,
   'b0000000-0000-4000-8000-000000000008', 'scheduled', 'generated', true),
  ('e0000000-0000-4000-8000-0000000000d2', 'hk_room', 'stayover', 'test:stay:1', 'Stayover · room 102', 'd0000000-0000-4000-8000-000000000005',
   (select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000005' and name = '102'), now(), now() + interval '4 hours', 15,
   'b0000000-0000-4000-8000-000000000008', 'scheduled', 'generated', true);

select pg_temp.login('attendant1@sample.test');
select isnt(public.start_checklist('e0000000-0000-4000-8000-0000000000d2'), null, 'the stayover room gets a checklist');
select is((select t.name from public.checklist_runs r join public.checklist_templates t on t.id = r.template_id where r.job_id = 'e0000000-0000-4000-8000-0000000000d2'),
  'Hotel room: stayover service', 'and it is the stayover checklist (not the checkout one)');
select lives_ok($$select public.start_checklist('e0000000-0000-4000-8000-0000000000d1')$$, 'the checkout room gets its checklist');
select lives_ok($$select public.hk_start('e0000000-0000-4000-8000-0000000000d1', now() - interval '50 minutes')$$, 'start (time stamped by the phone)');
select lives_ok($$select public.hk_pause('e0000000-0000-4000-8000-0000000000d1', now() - interval '30 minutes')$$, 'pause');
select lives_ok($$select public.hk_start('e0000000-0000-4000-8000-0000000000d1', now() - interval '20 minutes')$$, 'resume');
select throws_ok($$select public.hk_finish('e0000000-0000-4000-8000-0000000000d1')$$, 'P0007', null, 'finishing needs every item ticked and every required photo');
reset role;
update public.checklist_run_items set checked = true where run_id = (select id from public.checklist_runs where job_id = 'e0000000-0000-4000-8000-0000000000d1');
insert into public.attachments (path, property_id, entity_type, entity_id, content_type, size_bytes, is_sample)
select 'd0000000-0000-4000-8000-000000000005/test/' || ri.id || '.png', 'd0000000-0000-4000-8000-000000000005', 'checklist_run_item', ri.id, 'image/png', 10, true
from public.checklist_run_items ri join public.checklist_template_items ti on ti.id = ri.template_item_id
where ri.run_id = (select id from public.checklist_runs where job_id = 'e0000000-0000-4000-8000-0000000000d1') and ti.requires_photo;
select pg_temp.login('attendant1@sample.test');
select lives_ok($$select public.hk_finish('e0000000-0000-4000-8000-0000000000d1')$$, 'then the room can be finished');
select ok(public.job_minutes_worked('e0000000-0000-4000-8000-0000000000d1') between 39 and 41, 'time on task is the worked segments only (20 + 20 minutes)');
select throws_ok($$select public.hk_start('e0000000-0000-4000-8000-0000000000d1')$$, 'P0001', null, 'a finished room can''t be started again');

select lives_ok($$select public.report_problem('e0000000-0000-4000-8000-0000000000d2', 'Lamp broken', '', false)$$, 'an attendant reports a problem');
select is((select type from public.items where title = 'Room 102: Lamp broken'), 'work_order', 'a problem reported in a hotel room becomes a work order');
insert into public.lost_found_items (property_id, unit_id, description, storage_spot)
  values ('d0000000-0000-4000-8000-000000000005', (select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000005' and name = '102'), 'Sample: phone charger', 'Front desk drawer');
select pg_temp.login('cleaner1@sample.test');
select is((select count(*)::int from public.lost_found_items), 0, 'other staff can''t see lost and found items');

select * from finish();
rollback;
