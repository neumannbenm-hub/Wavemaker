-- Sample users of each role see only what their role and properties allow.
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

-- Owner with MFA sees everything
select pg_temp.login('owner@sample.test', 'aal2');
select is((select count(*)::int from public.properties), 5, 'owner (MFA) sees all 5 sample properties');
select is((select count(*)::int from public.people), 8, 'owner (MFA) sees all people');
select ok((select count(*) from public.audit_log) > 0, 'owner (MFA) can read the audit log');
select ok((select count(*) from public.integration_connections) > 0, 'owner (MFA) sees integration connections');

-- Owner WITHOUT MFA sees nothing beyond their own row
select pg_temp.login('owner@sample.test', 'aal1');
select is((select count(*)::int from public.properties), 0, 'owner without MFA sees no properties');
select is((select count(*)::int from public.integration_connections), 0, 'owner without MFA sees no integrations');
select is((select count(*)::int from public.memberships), 1, 'owner without MFA still sees own membership (so the app can ask for MFA)');

-- Hotel GM: only Sample Hotel A
select pg_temp.login('gm.hotel@sample.test');
select results_eq('select name from public.properties order by name', array['Sample Hotel A'], 'GM sees only their hotel');
select is((select count(*)::int from public.audit_log), 0, 'GM cannot read the audit log');
select results_eq('select full_name from public.people order by full_name',
  array['Sample Hotel GM', 'Test Front Desk 1'], 'GM sees only people at their hotel');

-- Housekeeping lead: the rentals group (including the archived one, read-only)
select pg_temp.login('hk.lead@sample.test');
select is((select count(*)::int from public.properties), 3, 'housekeeping lead sees the 3 sample rentals');

-- Cleaner: only their one property
select pg_temp.login('cleaner1@sample.test');
select results_eq('select name from public.properties', array['Sample Lakeview Cottage'], 'cleaner sees only their assigned property');
select results_eq('select full_name from public.people', array['Test Cleaner 1'], 'cleaner sees only themself');
select is((select count(*)::int from public.property_access_info), 1, 'cleaner sees wifi for their property');
select is((select count(*)::int from public.settings where not visible_to_all), 0, 'cleaner cannot read owner-only settings');

-- Contractor at Dune House cannot see Lakeview's closet code
select pg_temp.login('contractor1@sample.test');
select is((select count(*)::int from public.property_access_info where property_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'contractor cannot see another property''s wifi');

select * from finish();
rollback;
