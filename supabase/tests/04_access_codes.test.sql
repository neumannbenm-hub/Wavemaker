-- Hard rule 3 (changed 2026-11-27): access codes only in the encrypted store,
-- revealed by allowed people, every reveal logged.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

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

-- The code table holds no code value, only a Vault id.
select hasnt_column('public', 'property_access_codes', 'code', 'the codes table has no plain code column');
select is((select count(*)::int from information_schema.columns
  where table_schema = 'public' and table_name = 'property_access_info' and column_name = 'cleaner_closet_code'), 0,
  'the old plain closet-code column is gone');

-- Owner (MFA) can reveal; the reveal is logged
select pg_temp.login('owner@sample.test', 'aal2');
select is(public.reveal_access_code((select id from public.property_access_codes where label = 'Front door')),
  'SAMPLE-1111', 'owner can reveal a code');
select is((select count(*)::int from public.access_code_reveals where code_id = (select id from public.property_access_codes where label = 'Front door')), 1, 'the reveal is logged');

-- Cleaner without a job today/tomorrow: cannot see or reveal
select pg_temp.login('cleaner1@sample.test');
select is((select count(*)::int from public.property_access_codes), 0, 'cleaner with no job cannot see codes');
select throws_ok($$select public.reveal_access_code('00000000-0000-0000-0000-000000000000')$$, '42501', null,
  'cleaner with no job cannot reveal');

-- Give the cleaner a job at Lakeview tomorrow
reset role;
insert into public.jobs (kind, property_id, window_start, window_end, estimated_minutes, assignee_person_id, status, is_sample)
values ('turnover', 'd0000000-0000-4000-8000-000000000001',
        ((now() at time zone 'America/Detroit')::date + 1 + time '11:00') at time zone 'America/Detroit',
        ((now() at time zone 'America/Detroit')::date + 1 + time '16:00') at time zone 'America/Detroit',
        180, 'b0000000-0000-4000-8000-000000000004', 'scheduled', true);

select pg_temp.login('cleaner1@sample.test');
select is((select count(*)::int from public.property_access_codes), 2, 'cleaner with a job tomorrow sees that property''s codes');
select is(public.reveal_access_code((select id from public.property_access_codes where label = 'Cleaner closet')),
  'SAMPLE-0000', 'cleaner with a job tomorrow can reveal the closet code');
select is((select count(*)::int from public.access_code_reveals), 0, 'cleaners cannot read the reveal log');
select throws_ok($$select public.set_access_code('d0000000-0000-4000-8000-000000000001', 'other', 'X', '9999')$$,
  '42501', null, 'cleaners cannot set codes');

-- A job far in the future does not unlock codes
reset role;
update public.jobs set window_start = window_start + interval '10 days', window_end = window_end + interval '10 days'
  where assignee_person_id = 'b0000000-0000-4000-8000-000000000004';
select pg_temp.login('cleaner1@sample.test');
select is((select count(*)::int from public.property_access_codes), 0, 'a job 10 days out does not unlock codes');

-- GM of the hotel cannot see rental codes; contractor at Dune House with no job sees nothing
select pg_temp.login('gm.hotel@sample.test');
select is((select count(*)::int from public.property_access_codes), 0, 'hotel GM cannot see rental codes');

-- Owner sets a new code; it lands in Vault, not in a table column
select pg_temp.login('owner@sample.test', 'aal2');
select lives_ok($$select public.set_access_code('d0000000-0000-4000-8000-000000000002', 'garage', 'Garage keypad', '4455', 'Left garage door')$$,
  'owner can add a code');
reset role;
select is((select count(*)::int from public.audit_log where after::text ~ '(^|[^0-9a-f.:-])4455([^0-9a-f]|$)'), 0, 'the code value never reaches the audit log (as a value, not inside a random id)');

-- Codes are still rejected everywhere else
select pg_temp.login('owner@sample.test', 'aal2');
select throws_ok($$insert into public.items (type, title, body, property_id) values ('ticket', 'Lock issue', 'door code is 8812', 'd0000000-0000-4000-8000-000000000001')$$,
  'P0003', null, 'a code in a ticket is rejected');
select throws_ok($$update public.property_sections set body_md = 'Lockbox code: 2299' where section_key = 'cleaning' and property_id = 'd0000000-0000-4000-8000-000000000001'$$,
  'P0003', null, 'a code in an information section is rejected');

select * from finish();
rollback;
