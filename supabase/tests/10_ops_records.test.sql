-- Tickets, supplies, claims, vendors: hard rules 5 (one property per supply order)
-- and 7 (no claim filed without a recorded human approval), plus who sees what.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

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

-- Supplies: a low count drafts an order for that property only.
select pg_temp.login('cleaner1@sample.test');
select lives_ok($$select public.count_supply((select id from public.supply_items where property_id = 'd0000000-0000-4000-8000-000000000001' and name = 'Toilet paper'), 5)$$,
  'a cleaner working at the property records a supply count');
reset role;
select is((select count(*)::int from public.supply_orders where property_id = 'd0000000-0000-4000-8000-000000000001' and status = 'draft'), 1, 'a low count drafts a supply order');
select is((select quantity from public.supply_order_lines l join public.supply_orders o on o.id = l.order_id
  where o.property_id = 'd0000000-0000-4000-8000-000000000001' and l.name = 'Toilet paper' and l.archived_at is null), 19, 'the line tops the item back up to par (24 - 5)');
select throws_ok($$insert into public.supply_order_lines (order_id, supply_item_id, name, unit, quantity)
  values ((select id from public.supply_orders where property_id = 'd0000000-0000-4000-8000-000000000001' and status = 'draft'),
          (select id from public.supply_items where property_id = 'd0000000-0000-4000-8000-000000000002' and name = 'Trash bags'), 'x', 'x', 1)$$,
  '23514', null, 'hard rule 5: an order can''t contain another property''s supplies');

select pg_temp.login('cleaner1@sample.test');
select is((select count(*)::int from public.supply_orders), 0, 'a cleaner can''t see supply orders');
select is((select count(*)::int from public.claims), 0, 'a cleaner can''t see claims');
select is((select count(*)::int from public.vendors), 0, 'a cleaner can''t see vendors');
select throws_ok($$select public.set_supply_order_status((select id from public.supply_orders limit 1), 'approved')$$, null, null,
  'a cleaner can''t approve a supply order');

-- Claims: the housekeeping lead can draft and edit but not approve; nobody can file before approval.
select pg_temp.login('hk.lead@sample.test');
select throws_ok($$update public.claims set status = 'filed', filed_at = now() where title = 'Sample: stained sofa cushion'$$, null, null,
  'a claim can''t be set to filed directly');
reset role;
select is((select status from public.claims where title = 'Sample: stained sofa cushion'), 'draft', 'so it is still a draft');
select pg_temp.login('hk.lead@sample.test');
select throws_ok($$select public.set_claim_outcome((select id from public.claims where title = 'Sample: stained sofa cushion'), 'filed')$$, 'P0001', null,
  'hard rule 7: filing before approval is refused');
select throws_ok($$select public.approve_claim((select id from public.claims where title = 'Sample: stained sofa cushion'))$$, '42501', null,
  'a housekeeping lead can''t approve a claim');

select pg_temp.login('owner@sample.test', 'aal2');
select lives_ok($$select public.approve_claim((select id from public.claims where title = 'Sample: stained sofa cushion'))$$, 'the Owner approves the claim');
select lives_ok($$select public.set_claim_outcome((select id from public.claims where title = 'Sample: stained sofa cushion'), 'filed', 'HC-SAMPLE-1')$$,
  'then it can be marked filed');
reset role;
select throws_ok($$update public.claims set approved_at = null, approved_by = null where title = 'Sample: stained sofa cushion'$$, '23514', null,
  'a filed claim always keeps its approval');

select * from finish();
rollback;
