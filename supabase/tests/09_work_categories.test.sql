-- Work categories: everyone can read them, only the Owner edits them,
-- and every job gets one (turnovers default to Cleaning).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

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
insert into public.jobs (id, kind, property_id, window_start, window_end, estimated_minutes, is_sample) values
  ('e0000000-0000-4000-8000-0000000000c1', 'turnover', 'd0000000-0000-4000-8000-000000000001', now(), now() + interval '4 hours', 180, true),
  ('e0000000-0000-4000-8000-0000000000c2', 'winterization', 'd0000000-0000-4000-8000-000000000001', now(), now() + interval '4 hours', 180, true);
select is((select c.slug from public.jobs j join public.work_categories c on c.id = j.category_id where j.id = 'e0000000-0000-4000-8000-0000000000c1'),
  'cleaning', 'a turnover is filed under Cleaning automatically');
select is((select c.slug from public.jobs j join public.work_categories c on c.id = j.category_id where j.id = 'e0000000-0000-4000-8000-0000000000c2'),
  'seasonal', 'a winterization job is filed under Seasonal');

select pg_temp.login('cleaner1@sample.test');
select ok((select count(*) from public.work_categories) >= 7, 'staff can read the categories');
select throws_ok($$insert into public.work_categories (slug, name) values ('snow', 'Snow removal')$$, '42501', null, 'staff cannot add categories');

select pg_temp.login('hk.lead@sample.test');
select throws_ok($$insert into public.work_categories (slug, name) values ('snow', 'Snow removal')$$, '42501', null, 'managers cannot add categories either');

select pg_temp.login('owner@sample.test', 'aal2');
select lives_ok($$insert into public.work_categories (slug, name, color, skill) values ('snow', 'Snow removal', 'blue', 'snow')$$, 'the Owner adds a category');

select * from finish();
rollback;
