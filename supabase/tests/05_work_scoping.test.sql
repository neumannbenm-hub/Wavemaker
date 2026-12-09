-- Jobs, items, reservations, sections: who sees what.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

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
insert into public.reservations (property_id, system, external_id, check_in, check_out, status, guest_name, guest_count, is_sample)
values ('d0000000-0000-4000-8000-000000000001', 'ownerrez', 'T-1', current_date, current_date + 3, 'booked', 'Sample Guest', 4, true);
insert into public.jobs (id, kind, property_id, window_start, window_end, estimated_minutes, assignee_person_id, status, is_sample) values
  ('e0000000-0000-4000-8000-000000000001', 'turnover', 'd0000000-0000-4000-8000-000000000001', now(), now() + interval '5 hours', 180, 'b0000000-0000-4000-8000-000000000004', 'scheduled', true),
  ('e0000000-0000-4000-8000-000000000002', 'turnover', 'd0000000-0000-4000-8000-000000000002', now(), now() + interval '5 hours', 240, null, 'unassigned', true);

select pg_temp.login('cleaner1@sample.test');
select is((select count(*)::int from public.jobs where id in ('e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002')), 1, 'cleaner sees only their own job');
select is((select count(*)::int from public.reservations), 0, 'cleaner cannot see reservations (guest names)');
select is((select count(*)::int from public.property_sections where section_key = 'security'), 0, 'cleaner cannot see manager-only sections');
select ok((select count(*) from public.property_sections where section_key = 'cleaning') = 1, 'cleaner sees the cleaning section');
select lives_ok($$select public.job_check_in('e0000000-0000-4000-8000-000000000001')$$, 'cleaner can check in to their job');
select throws_ok($$select public.job_check_in('e0000000-0000-4000-8000-000000000002')$$, '42501', null, 'cleaner cannot check in to someone else''s job');
update public.jobs set assignee_person_id = 'b0000000-0000-4000-8000-000000000004' where id = 'e0000000-0000-4000-8000-000000000002';
reset role;
select is((select assignee_person_id from public.jobs where id = 'e0000000-0000-4000-8000-000000000002'), null, 'cleaner cannot assign jobs');

select pg_temp.login('hk.lead@sample.test');
select is((select count(*)::int from public.jobs where id in ('e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002')), 2, 'housekeeping lead sees all rental jobs');
select is((select count(*)::int from public.reservations where external_id = 'T-1'), 1, 'housekeeping lead sees reservations');
select lives_ok($$update public.jobs set assignee_person_id = 'b0000000-0000-4000-8000-000000000006', status = 'scheduled' where id = 'e0000000-0000-4000-8000-000000000002'$$,
  'housekeeping lead can assign');

select pg_temp.login('gm.hotel@sample.test');
select is((select count(*)::int from public.jobs j join public.properties p on p.id = j.property_id where p.business_unit = 'rental'), 0, 'hotel GM sees no rental jobs');
select throws_ok($$update public.properties set status = 'archived', archived_at = now() where id = 'd0000000-0000-4000-8000-000000000004'$$,
  '42501', null, 'a GM cannot archive a property');

select * from finish();
rollback;
