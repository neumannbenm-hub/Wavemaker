-- Hard rules enforced in the database.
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

-- Rule 3: door / lock / keybox codes rejected
select ok(app.contains_access_code('Door code 4821'), 'detects "Door code 4821"');
select ok(app.contains_access_code('lockbox combo is #1234'), 'detects lockbox combo');
select ok(app.contains_access_code('4821 is the keypad code'), 'detects reversed order');
select ok(not app.contains_access_code('Check the door, code red alert, call 2 people'), 'ignores text without a code number');

select pg_temp.login('owner@sample.test', 'aal2');
select throws_ok(
  $$update public.properties set notes = 'Front door code: 5521' where name = 'Sample Dune House'$$,
  'P0003', null, 'a door code in property notes is rejected');
select throws_ok(
  $$insert into public.settings (key, value) values ('test.bad', '{"keybox_code": "9911"}')$$,
  'P0003', null, 'a keybox code field inside JSON is rejected');
select lives_ok(
  $$update public.property_access_info set wifi_password = 'door code 1234 lol' where wifi_network = 'SampleLakeview-Guest'$$,
  'wifi passwords are allowed in their own field');

reset role;
select is(
  (select count(*)::int from public.audit_log where table_name = 'property_access_info'
     and (after::text like '%door code 1234%' or before::text like '%sample-wifi-pass%')),
  0, 'wifi passwords are never copied into the audit log');

-- Rule 4: nothing is hard-deleted, archived properties are read-only
reset role;
select throws_ok($$delete from public.people where is_sample$$, 'P0004', null,
  'even the database superuser cannot delete people');
select pg_temp.login('owner@sample.test', 'aal2');
select throws_ok($$delete from public.properties where name = 'Sample Dune House'$$, '42501', null,
  'signed-in users have no delete permission on properties');
select throws_ok(
  $$update public.properties set name = 'Renamed' where status = 'archived'$$,
  'P0006', null, 'an archived property is read-only');

-- Rule 1: OwnerRez can never have writes enabled
select throws_ok(
  $$update public.integration_connections set writes_enabled = true where system = 'ownerrez'$$,
  '23514', null, 'OwnerRez writes cannot be enabled');

-- Rule 8: only the Owner can turn on an outside-write switch, and it is audit-logged
select pg_temp.login('gm.hotel@sample.test');
update public.integration_connections set writes_enabled = true where system = 'turno';
reset role;
select is((select writes_enabled from public.integration_connections where system = 'turno'), false,
  'a GM cannot turn on Turno writes');
select pg_temp.login('owner@sample.test', 'aal2');
update public.integration_connections set writes_enabled = true where system = 'turno';
reset role;
select ok(exists (select 1 from public.audit_log where table_name = 'integration_connections' and action = 'update'
  and (after ->> 'writes_enabled')::boolean and not (before ->> 'writes_enabled')::boolean),
  'turning on Turno writes is recorded in the audit log');

-- Rule 11: credentials are encrypted and never readable from the app
select pg_temp.login('owner@sample.test', 'aal2');
select lives_ok(
  $$select public.save_integration_credential((select id from public.integration_connections where system = 'turno'), 'api_key', 'sample-not-a-real-key')$$,
  'owner can save a credential');
select throws_ok($$select * from vault.decrypted_secrets$$, '42501', null,
  'signed-in users cannot read decrypted secrets');
select throws_ok($$select app.read_integration_credential(id) from public.integration_credentials$$, '42501', null,
  'signed-in users cannot call the decrypt function');
select pg_temp.login('gm.hotel@sample.test');
select throws_ok(
  $$select public.save_integration_credential((select id from public.integration_connections limit 1), 'api_key', 'x-not-real')$$,
  '42501', null, 'non-owners cannot save credentials');

select * from finish();
rollback;
