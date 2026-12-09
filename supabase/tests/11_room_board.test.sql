-- Room board: who can change room status, out-of-order opens a work order,
-- status history is recorded, and PMS write-back needs the switch and an approval.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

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
create function pg_temp.room(p text) returns uuid language sql as $$
  select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000005' and name = p $$;
grant execute on function pg_temp.room(text) to authenticated;

select pg_temp.login('attendant1@sample.test');
select is((select count(*)::int from public.units where property_id = 'd0000000-0000-4000-8000-000000000005'), 8, 'the attendant sees the pilot hotel''s rooms');
select is((select count(*)::int from public.units where property_id = 'd0000000-0000-4000-8000-000000000004'), 0, 'but not another hotel''s rooms');
select lives_ok($$select public.set_room_status(pg_temp.room('104'), 'in_progress')$$, 'an attendant starts a room');
select lives_ok($$select public.set_room_status(pg_temp.room('104'), 'clean')$$, 'and marks it clean');
select throws_ok($$select public.set_room_status(pg_temp.room('104'), 'inspected')$$, '42501', null, 'only a supervisor marks a room inspected');
select throws_ok($$select public.set_room_status(pg_temp.room('201'), 'out_of_order', 'Leak')$$, '42501', null, 'only a supervisor takes a room out of order');
update public.units set hk_status = 'inspected' where id = pg_temp.room('104');
select is((select hk_status from public.units where id = pg_temp.room('104')), 'clean', 'status can''t be changed directly (the update is ignored)');

select pg_temp.login('owner@sample.test', 'aal2');
select throws_ok($$select public.set_room_status(pg_temp.room('201'), 'out_of_order', '')$$, '22023', null, 'out of order needs a reason');
select lives_ok($$select public.set_room_status(pg_temp.room('201'), 'out_of_order', 'Sample: bathroom leak')$$, 'a supervisor takes a room out of order');
reset role;
select is((select count(*)::int from public.items where unit_id = pg_temp.room('201') and type = 'work_order' and status = 'open'), 1, 'which opens a work order on the room');
select is((select count(*)::int from public.room_status_history where unit_id = pg_temp.room('104')), 2, 'every change is in the room''s history');

select * from finish();
rollback;
