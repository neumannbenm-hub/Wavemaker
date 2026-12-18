-- People → Add person: only the Owner adds people, nobody becomes a second Owner, the new person
-- is scoped to the place chosen, and their first sign-in is matched to them by confirmed email.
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
create temp table prop as select id from public.properties where id = 'd0000000-0000-4000-8000-000000000001';
grant select on prop to authenticated;

select pg_temp.login('gm.hotel@sample.test');
select throws_ok($$select public.add_person('Sample New Cleaner', 'new.cleaner@sample.test', 'cleaner', (select id from prop))$$,
  '42501', null, 'a GM cannot add people');

select pg_temp.login('owner@sample.test', 'aal2');
select throws_ok($$select public.add_person('Second Owner', 'second.owner@sample.test', 'owner', null, null, true)$$,
  '22023', null, 'nobody can be added as a second Owner');
select throws_ok($$select public.add_person('No Place', 'no.place@sample.test', 'cleaner')$$,
  '22023', null, 'a place (property, group or all) is required');
select throws_ok($$select public.add_person('Dup', 'CLEANER1@sample.test', 'cleaner', (select id from prop))$$,
  '23505', null, 'an email already in People is refused (any letter case)');
select lives_ok($$select public.add_person(' Sample New Cleaner ', ' New.Cleaner@Sample.test ', 'cleaner', (select id from prop),
  null, false, '555-0100', 'employee', 'es')$$, 'the Owner adds a cleaner at one property');
select is((select array[full_name, email, phone, coalesce(user_id::text, 'none')] from public.people where email = 'new.cleaner@sample.test'),
  array['Sample New Cleaner', 'new.cleaner@sample.test', '555-0100', 'none'], 'the name and email are tidied and there is no login yet');
select is((select array[m.role::text, m.property_id::text, m.all_properties::text] from public.memberships m
  join public.people p on p.id = m.person_id where p.email = 'new.cleaner@sample.test'),
  array['cleaner', (select id::text from prop), 'false'], 'the cleaner is scoped to that one property');
select is((select language from public.user_preferences u join public.people p on p.id = u.person_id where p.email = 'new.cleaner@sample.test'),
  'es', 'their screens will be in Spanish');
select ok(exists(select 1 from public.audit_log where table_name = 'people' and action = 'insert'
  and record_id = (select id::text from public.people where email = 'new.cleaner@sample.test')), 'adding them is in the audit log');

-- Their invitation is accepted: Supabase creates a confirmed login with that email.
reset role;
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('e0000000-0000-4000-8000-0000000000aa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'new.cleaner@sample.test', now(), '{}', '{}', now(), now());
create temp table newp as select id from public.people where email = 'new.cleaner@sample.test';
grant select on newp to authenticated;
select pg_temp.login('new.cleaner@sample.test');
select is((select public.my_access()), null, 'before matching, the new login sees nothing');
select is(public.link_my_person(), (select id from newp),
  'their first sign-in is matched to the person the Owner added');
select is((select (public.my_access() ->> 'full_name')), 'Sample New Cleaner', 'and they are now signed in as that person');

-- Someone else's login cannot take over a person by calling it again.
select pg_temp.login('cleaner1@sample.test');
select is(public.link_my_person(), (select id from public.people where email = 'cleaner1@sample.test'),
  'an already-matched login stays matched to itself');

select * from finish();
rollback;
