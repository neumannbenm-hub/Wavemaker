-- Problem reports from cleaners: a kind (broken, damaged, missing, other), every report linked to
-- its job, photos attached by the reporter, other field staff can't see them, codes are rejected.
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

reset role;
create temp table j as select id, property_id from public.jobs where title = 'Sample turnover (done)' limit 1;
grant select on j to authenticated;

select pg_temp.login('cleaner1@sample.test');
select lives_ok($$select public.report_problem((select id from j), 'Coffee table scratched', 'Deep scratch on top', false, 'damaged')$$,
  'a cleaner reports damage on their job');
select is((select array[problem_kind, type, source_job_id::text] from public.items where title = 'Coffee table scratched'),
  array['damaged', 'ticket', (select id::text from j)], 'the report keeps its kind and the job it came from (a ticket at a rental)');
select lives_ok($$select public.report_problem((select id from j), 'Blender missing', '', false)$$, 'the old call without a kind still works');
select is((select array[problem_kind, source_job_id::text] from public.items where title = 'Blender missing'),
  array['other', (select id::text from j)], 'a second report on the same job is linked to it too (kind defaults to other)');
select throws_ok($$select public.report_problem((select id from j), 'Lamp', '', false, 'exploded')$$, '22023', null, 'an unknown kind is refused');
select throws_ok($$select public.report_problem((select id from j), 'Door code 4821 does not work', '', false, 'broken')$$,
  null, null, 'an access code in a report is refused');
select lives_ok($$insert into public.attachments (path, property_id, entity_type, entity_id, content_type, size_bytes)
  values ((select property_id from j) || '/items/' || (select id from public.items where title = 'Coffee table scratched') || '/a.jpg',
          (select property_id from j), 'item', (select id from public.items where title = 'Coffee table scratched'), 'image/jpeg', 1000)$$,
  'the cleaner attaches a photo to their report');
select is((select count(*)::int from public.attachments where entity_type = 'item' and entity_id = (select id from public.items where title = 'Coffee table scratched')),
  1, 'and sees it');

select pg_temp.login('contractor1@sample.test');
select is((select count(*)::int from public.items where title = 'Coffee table scratched'), 0, 'other field staff do not see the report');

select pg_temp.login('owner@sample.test', 'aal2');
select is((select count(*)::int from public.attachments a join public.items i on i.id = a.entity_id
  where a.entity_type = 'item' and i.title = 'Coffee table scratched'), 1, 'the Owner sees the report and its photo');

select * from finish();
rollback;
