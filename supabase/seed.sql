-- =============================================================================
-- SAMPLE DATA ONLY. Every row is fake and marked is_sample = true.
-- No real guests, codes, rates or people. Emails use the reserved .test domain.
-- Locally, magic-link emails arrive in Mailpit: http://127.0.0.1:54324
-- =============================================================================

-- Sample sign-in accounts (one per role).
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, now(),
       '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
from (values
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'owner@sample.test'),
  ('a0000000-0000-4000-8000-000000000002'::uuid, 'gm.hotel@sample.test'),
  ('a0000000-0000-4000-8000-000000000003'::uuid, 'hk.lead@sample.test'),
  ('a0000000-0000-4000-8000-000000000004'::uuid, 'cleaner1@sample.test'),
  ('a0000000-0000-4000-8000-000000000005'::uuid, 'maintenance1@sample.test'),
  ('a0000000-0000-4000-8000-000000000006'::uuid, 'contractor1@sample.test'),
  ('a0000000-0000-4000-8000-000000000007'::uuid, 'frontdesk1@sample.test'),
  ('a0000000-0000-4000-8000-000000000008'::uuid, 'attendant1@sample.test')
) as u(id, email);

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), id, id::text, jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users where email like '%@sample.test';

insert into public.people (id, user_id, full_name, email, employment_type, is_sample) values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Sample Owner', 'owner@sample.test', 'employee', true),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Sample Hotel GM', 'gm.hotel@sample.test', 'employee', true),
  ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003', 'Test Housekeeping Lead', 'hk.lead@sample.test', 'employee', true),
  ('b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000004', 'Test Cleaner 1', 'cleaner1@sample.test', 'contractor', true),
  ('b0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000005', 'Test Maintenance Tech 1', 'maintenance1@sample.test', 'employee', true),
  ('b0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000006', 'Test Contractor 1', 'contractor1@sample.test', 'contractor', true),
  ('b0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000007', 'Test Front Desk 1', 'frontdesk1@sample.test', 'employee', true);

insert into public.property_groups (id, name, business_unit, is_sample) values
  ('c0000000-0000-4000-8000-000000000001', 'Sample Rentals', 'rental', true),
  ('c0000000-0000-4000-8000-000000000002', 'Sample Hotel A', 'hotel', true),
  ('c0000000-0000-4000-8000-000000000003', 'Sample Hotel B', 'hotel', true);

insert into public.properties (id, group_id, name, business_unit, timezone, pms_system, default_checkin_time, default_checkout_time, status, archived_at, is_sample) values
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Sample Lakeview Cottage', 'rental', 'America/Detroit', 'ownerrez', '16:00', '11:00', 'active', null, true),
  ('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'Sample Dune House', 'rental', 'America/Detroit', 'ownerrez', '16:00', '10:00', 'active', null, true),
  ('d0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'Sample Orchard Cabin (archived)', 'rental', 'America/Detroit', 'ownerrez', '16:00', '11:00', 'archived', now(), true),
  ('d0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002', 'Sample Hotel A', 'hotel', 'America/New_York', 'cloudbeds', '15:00', '11:00', 'active', null, true),
  ('d0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000003', 'Sample Hotel B', 'hotel', 'America/New_York', 'mews', '15:00', '11:00', 'active', null, true);

insert into public.memberships (person_id, role, all_properties, property_id, property_group_id, is_sample) values
  ('b0000000-0000-4000-8000-000000000001', 'owner',       true,  null, null, true),
  ('b0000000-0000-4000-8000-000000000002', 'gm',          false, null, 'c0000000-0000-4000-8000-000000000002', true),
  ('b0000000-0000-4000-8000-000000000003', 'hk_lead',     false, null, 'c0000000-0000-4000-8000-000000000001', true),
  ('b0000000-0000-4000-8000-000000000004', 'cleaner',     false, 'd0000000-0000-4000-8000-000000000001', null, true),
  ('b0000000-0000-4000-8000-000000000005', 'maintenance', false, 'd0000000-0000-4000-8000-000000000002', null, true),
  ('b0000000-0000-4000-8000-000000000006', 'contractor',  false, 'd0000000-0000-4000-8000-000000000002', null, true),
  ('b0000000-0000-4000-8000-000000000007', 'hotel_staff', false, null, 'c0000000-0000-4000-8000-000000000002', true);

insert into public.user_preferences (person_id, language, is_sample)
select id, 'en', true from public.people where is_sample;

-- Fake wifi (its own field) and fake access codes (encrypted in Vault).
insert into public.property_access_info (property_id, wifi_network, wifi_password, is_sample) values
  ('d0000000-0000-4000-8000-000000000001', 'SampleLakeview-Guest', 'sample-wifi-pass', true);

do $$
declare v uuid;
begin
  v := vault.create_secret('SAMPLE-0000', 'access-code:sample-closet', 'Sample access code');
  insert into public.property_access_codes (property_id, kind, label, location, vault_secret_id, is_sample)
    values ('d0000000-0000-4000-8000-000000000001', 'closet', 'Cleaner closet', 'Garage, left shelf', v, true);
  v := vault.create_secret('SAMPLE-1111', 'access-code:sample-door', 'Sample access code');
  insert into public.property_access_codes (property_id, kind, label, location, vault_secret_id, is_sample)
    values ('d0000000-0000-4000-8000-000000000001', 'guest_door', 'Front door', 'Front door smart lock', v, true);
  v := vault.create_secret('SAMPLE-2222', 'access-code:sample-dune', 'Sample access code');
  insert into public.property_access_codes (property_id, kind, label, location, vault_secret_id, is_sample)
    values ('d0000000-0000-4000-8000-000000000002', 'lockbox', 'Lockbox', 'Side door', v, true);
end $$;

-- Sample property details and locations (fake coordinates near Southwest Michigan).
update public.properties set bedrooms = 3, bathrooms = 2, max_occupancy = 8, has_pool = false, has_hot_tub = true,
  trash_day = 'Thursday', turnover_minutes = 180, address = '100 Sample Lake Rd, Sampletown, MI',
  latitude = 42.0900, longitude = -86.4800
  where id = 'd0000000-0000-4000-8000-000000000001';
update public.properties set bedrooms = 4, bathrooms = 3, max_occupancy = 10, has_pool = true, has_hot_tub = false,
  turnover_minutes = 240, address = '200 Sample Dune Ave, Sampletown, MI', latitude = 41.9500, longitude = -86.5500
  where id = 'd0000000-0000-4000-8000-000000000002';

-- Information page sections for each sample property, from the standard template.
insert into public.property_sections (property_id, section_key, title, position, audience, fields, source, is_sample)
select p.id, t.section_key, t.title, t.position, t.audience, t.default_fields, 'template', true
from public.properties p cross join public.section_templates t
where p.is_sample and p.business_unit = 'rental';

update public.property_sections set fields = '[{"label":"Linen closet","value":"Upstairs hallway"},{"label":"Supplies","value":"Garage cabinet"}]',
  body_md = 'Strip all beds. Start the dishwasher before you leave.'
  where property_id = 'd0000000-0000-4000-8000-000000000001' and section_key = 'cleaning';

-- Skills and fake home bases.
update public.people set skills = array['cleaning', 'inspection'], home_latitude = 42.10, home_longitude = -86.45
  where id = 'b0000000-0000-4000-8000-000000000004';
update public.people set skills = array['maintenance', 'winterization'], home_latitude = 41.98, home_longitude = -86.52
  where id = 'b0000000-0000-4000-8000-000000000005';
update public.people set skills = array['cleaning'] where id = 'b0000000-0000-4000-8000-000000000006';

-- Weekly availability for the cleaner (Mon-Sat, 8 AM - 6 PM).
insert into public.availability_rules (person_id, weekday, start_time, end_time, is_sample)
select 'b0000000-0000-4000-8000-000000000004', d, '08:00', '18:00', true from generate_series(1, 6) d;

-- Hotel rooms for Sample Hotel A.
insert into public.units (property_id, name, room_type, floor, is_sample)
select 'd0000000-0000-4000-8000-000000000004', (100 * f + r)::text, case when r <= 2 then 'King' else 'Double Queen' end, f::text, true
from generate_series(1, 2) f, generate_series(1, 4) r;

-- Link sample properties to the stub booking-system listings.
update public.properties set pms_property_id = 'OR-1001' where id = 'd0000000-0000-4000-8000-000000000001';
update public.properties set pms_property_id = 'OR-1002' where id = 'd0000000-0000-4000-8000-000000000002';
update public.properties set pms_property_id = 'CB-HOTEL-A' where id = 'd0000000-0000-4000-8000-000000000004';
update public.properties set pms_property_id = 'MEWS-HOTEL-B' where id = 'd0000000-0000-4000-8000-000000000005';
update public.units set pms_unit_id = name where property_id = 'd0000000-0000-4000-8000-000000000004';
insert into public.units (property_id, name, room_type, floor, pms_unit_id, is_sample)
select 'd0000000-0000-4000-8000-000000000005', (100 * f + r)::text, case when r <= 2 then 'King' else 'Double Queen' end, f::text,
       'B' || (100 * f + r)::text, true
from generate_series(1, 2) f, generate_series(1, 4) r;

-- Phase 3 (workforce): more sample availability and FAKE sample pay rates.
insert into public.availability_rules (person_id, weekday, start_time, end_time, is_sample)
select 'b0000000-0000-4000-8000-000000000005', d, '09:00', '17:00', true from generate_series(1, 5) d;
insert into public.availability_rules (person_id, weekday, start_time, end_time, is_sample)
select 'b0000000-0000-4000-8000-000000000006', d, '09:00', '15:00', true from unnest(array[2, 4]) d;
insert into public.availability_rules (person_id, weekday, start_time, end_time, is_sample)
select 'b0000000-0000-4000-8000-000000000007', d, '07:00', '15:00', true from generate_series(0, 6) d;
update public.people set skills = array['cleaning'] where id = 'b0000000-0000-4000-8000-000000000007';

insert into public.pay_rates (person_id, property_id, category_id, basis, amount, notes, is_sample) values
  (null, null, (select id from public.work_categories where slug = 'cleaning'), 'per_job', 95.00, 'Sample default cleaning rate', true),
  ('b0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000001', (select id from public.work_categories where slug = 'cleaning'), 'per_job', 110.00, 'Sample: cleaner at Lakeview', true),
  (null, null, (select id from public.work_categories where slug = 'inspection'), 'per_job', 40.00, 'Sample inspection rate', true),
  (null, null, (select id from public.work_categories where slug = 'maintenance'), 'hourly', 32.00, 'Sample maintenance hourly rate', true),
  ('b0000000-0000-4000-8000-000000000006', null, null, 'hourly', 45.00, 'Sample contractor hourly rate', true);

-- FAKE completed jobs (last few days) so labor cost and payroll have something to show.
insert into public.jobs (kind, title, property_id, window_start, window_end, estimated_minutes, assignee_person_id, status, checked_in_at, checked_out_at, source, is_sample) values
  ('turnover', 'Sample turnover (done)', 'd0000000-0000-4000-8000-000000000001',
   (current_date - 2) + time '11:00', (current_date - 2) + time '16:00', 180, 'b0000000-0000-4000-8000-000000000004', 'completed',
   (current_date - 2) + time '11:05', (current_date - 2) + time '14:20', 'manual', true),
  ('maintenance', 'Sample: replace porch light (done)', 'd0000000-0000-4000-8000-000000000002',
   (current_date - 1) + time '13:00', (current_date - 1) + time '17:00', 90, 'b0000000-0000-4000-8000-000000000005', 'completed',
   (current_date - 1) + time '13:10', (current_date - 1) + time '15:10', 'manual', true),
  ('other', 'Sample: haul away old grill (done)', 'd0000000-0000-4000-8000-000000000002',
   (current_date - 1) + time '09:00', (current_date - 1) + time '12:00', 60, 'b0000000-0000-4000-8000-000000000006', 'completed',
   null, null, 'manual', true);

-- Tickets, supplies, claims, vendors: FAKE sample rows.
insert into public.vendors (id, name, services, contact_name, email, phone, notes, preferred, is_sample) values
  ('f1000000-0000-4000-8000-000000000001', 'Sample Plumbing Co', array['plumbing'], 'Pat Sample', 'pat@plumbing.sample.test', '(555) 010-0201', 'Fake vendor for demos.', true, true),
  ('f1000000-0000-4000-8000-000000000002', 'Sample Lawn & Snow', array['landscaping', 'snow removal'], 'Lee Sample', 'lee@lawn.sample.test', '(555) 010-0202', 'Fake vendor for demos.', false, true);
insert into public.vendor_documents (vendor_id, kind, title, expires_on, is_sample) values
  ('f1000000-0000-4000-8000-000000000001', 'insurance', 'General liability certificate (sample)', current_date + 20, true),
  ('f1000000-0000-4000-8000-000000000002', 'w9', 'W-9 (sample)', null, true);

insert into public.items (type, title, body, priority, property_id, category_id, vendor_id, status, source, is_sample) values
  ('ticket', 'Sample: kitchen faucet drips', 'Slow drip from the kitchen faucet, worse when hot.', 'normal', 'd0000000-0000-4000-8000-000000000001',
    (select id from public.work_categories where slug = 'maintenance'), 'f1000000-0000-4000-8000-000000000001', 'open', 'manual', true),
  ('ticket', 'Sample: porch step loose', 'Second porch step moves when stepped on.', 'high', 'd0000000-0000-4000-8000-000000000002',
    (select id from public.work_categories where slug = 'maintenance'), null, 'open', 'manual', true);

insert into public.supply_items (property_id, name, unit, par_level, reorder_at, on_hand, storage_spot, source, is_sample) values
  ('d0000000-0000-4000-8000-000000000001', 'Toilet paper', 'rolls', 24, 8, 20, 'Hall closet', 'Warehouse club', true),
  ('d0000000-0000-4000-8000-000000000001', 'Paper towels', 'rolls', 12, 4, 10, 'Hall closet', 'Warehouse club', true),
  ('d0000000-0000-4000-8000-000000000001', 'Dish soap', 'bottles', 4, 1, 3, 'Under kitchen sink', null, true),
  ('d0000000-0000-4000-8000-000000000001', 'Coffee pods', 'pods', 48, 12, 40, 'Kitchen drawer', null, true),
  ('d0000000-0000-4000-8000-000000000002', 'Toilet paper', 'rolls', 18, 6, 15, 'Garage shelf', null, true),
  ('d0000000-0000-4000-8000-000000000002', 'Trash bags', 'bags', 30, 10, 25, 'Garage shelf', null, true);

insert into public.claims (property_id, platform, title, description, amount, incident_date, checkout_date, deadline_on, status, is_sample) values
  ('d0000000-0000-4000-8000-000000000001', 'airbnb', 'Sample: stained sofa cushion', 'Red wine stain on the living room sofa cushion found at turnover.',
    180.00, current_date - 2, current_date - 2, current_date + 12, 'draft', true);

-- Phase 5a: the pilot hotel (Sample Hotel B stands in for The Warren, on Mews). FAKE rooms and staff.
insert into public.people (id, user_id, full_name, email, employment_type, skills, is_sample) values
  ('b0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000008', 'Test Room Attendant 1', 'attendant1@sample.test', 'employee', array['cleaning'], true);
insert into public.memberships (person_id, role, all_properties, property_id, property_group_id, is_sample) values
  ('b0000000-0000-4000-8000-000000000008', 'hotel_staff', false, null, 'c0000000-0000-4000-8000-000000000003', true);
insert into public.availability_rules (person_id, weekday, start_time, end_time, is_sample)
select 'b0000000-0000-4000-8000-000000000008', d, '08:00', '16:00', true from generate_series(1, 5) d;
insert into public.user_preferences (person_id, is_sample)
select 'b0000000-0000-4000-8000-000000000008', true where not exists (select 1 from public.user_preferences where person_id = 'b0000000-0000-4000-8000-000000000008');
insert into public.hotel_zones (property_id, name, kind, sort, is_sample) values
  ('d0000000-0000-4000-8000-000000000005', 'Floor 1', 'floor', 10, true),
  ('d0000000-0000-4000-8000-000000000005', 'Floor 2', 'floor', 20, true);
update public.units u set zone_id = z.id, sort = u.name::int, hk_status = case when u.name in ('101', '203') then 'clean' when u.name = '102' then 'inspected' else 'dirty' end
from public.hotel_zones z
where u.property_id = 'd0000000-0000-4000-8000-000000000005' and z.property_id = u.property_id and z.name = 'Floor ' || u.floor;

-- Phase 5b: the pilot hotel's (editable) housekeeping defaults and FAKE room-type standards.
insert into public.hotel_settings (property_id, tasks_enabled, stayover_every_days, stayover_skip_dnd, measure, shift_start, shift_end, languages, is_sample)
values ('d0000000-0000-4000-8000-000000000005', true, 1, true, 'minutes', '09:00', '17:00', '{en,es}', true);
insert into public.hotel_task_rules (property_id, event, enabled, priority, minutes_override, is_sample)
select 'd0000000-0000-4000-8000-000000000005', e, e <> 'arrival', case when e = 'room_move' then 'high' else 'normal' end,
       case when e in ('arrival', 'inspection') then 10 else null end, true
from unnest(array['departure', 'stayover', 'arrival', 'room_move', 'inspection', 'block']) e;
insert into public.labor_standards (property_id, job_kind, room_type, clean_type, minutes, credits, notes, is_sample) values
  ('d0000000-0000-4000-8000-000000000005', 'hk_room', 'King', 'departure', 35, 1.0, 'Sample', true),
  ('d0000000-0000-4000-8000-000000000005', 'hk_room', 'King', 'stayover', 15, 0.5, 'Sample', true),
  ('d0000000-0000-4000-8000-000000000005', 'hk_room', 'Double Queen', 'departure', 40, 1.2, 'Sample', true),
  ('d0000000-0000-4000-8000-000000000005', 'hk_room', 'Double Queen', 'stayover', 20, 0.6, 'Sample', true);

-- Phase 5e: FAKE equipment and a preventive plan at the pilot hotel, and a fake HVAC vendor.
insert into public.vendors (id, name, services, contact_name, email, phone, notes, is_sample) values
  ('f1000000-0000-4000-8000-000000000003', 'Sample Heating & Air', array['hvac'], 'Sam Sample', 'sam@hvac.sample.test', '(555) 010-0203', 'Fake vendor for demos.', true);
insert into public.assets (id, property_id, unit_id, location, name, kind, make, model, serial_number, installed_on, warranty_until, vendor_id, is_sample) values
  ('f2000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000005',
   (select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000005' and name = '101'), 'Under the window', 'Room 101 PTAC unit', 'hvac',
   'SampleAir', 'PT-12', 'SAMPLE-0001', current_date - 900, current_date + 200, 'f1000000-0000-4000-8000-000000000003', true),
  ('f2000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000005', null, 'Basement', 'Water heater', 'plumbing',
   'SampleHeat', 'WH-80', 'SAMPLE-0002', current_date - 2000, current_date - 100, 'f1000000-0000-4000-8000-000000000001', true),
  ('f2000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000005', null, 'Floor 2 hallway', 'Ice machine', 'appliance',
   'SampleIce', 'IM-1', 'SAMPLE-0003', current_date - 400, null, null, true);
insert into public.maintenance_plans (id, property_id, unit_id, asset_id, title, body, every_count, every_unit, next_due_on, lead_days, is_sample) values
  ('f3000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000005',
   (select id from public.units where property_id = 'd0000000-0000-4000-8000-000000000005' and name = '101'), 'f2000000-0000-4000-8000-000000000001',
   'Clean PTAC filter', 'Pull the filter, rinse, dry, refit. Check the drain.', 3, 'month', current_date + 5, 7, true),
  ('f3000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000005', null, 'f2000000-0000-4000-8000-000000000003',
   'Descale ice machine', '', 6, 'month', current_date + 60, 7, true);

-- Phase 5f: FAKE hotel supplies with what each clean uses (all editable).
insert into public.supply_items (property_id, name, unit, category, zone_id, par_level, reorder_at, on_hand, per_departure, per_stayover, cost_each, storage_spot, is_sample)
select 'd0000000-0000-4000-8000-000000000005', v.name, v.unit, v.category, z.id, v.par, v.reorder, v.on_hand, v.dep, v.stay, v.cost, v.spot, true
from (values
  ('Shampoo', 'bottles', 'amenity', 'Floor 1', 200, 60, 150, 2.0, 0.5, 0.60, 'Floor 1 closet'),
  ('Body wash', 'bottles', 'amenity', 'Floor 1', 200, 60, 150, 2.0, 0.5, 0.60, 'Floor 1 closet'),
  ('Toilet paper', 'rolls', 'paper', 'Floor 1', 300, 80, 240, 2.0, 1.0, 0.45, 'Floor 1 closet'),
  ('Bath towels', 'towels', 'linen', 'Floor 2', 120, 40, 100, 4.0, 2.0, null, 'Floor 2 closet'),
  ('Bathroom cleaner', 'bottles', 'cleaning', 'Floor 2', 24, 6, 20, 0.1, 0.05, 4.50, 'Floor 2 closet')
) v(name, unit, category, zone, par, reorder, on_hand, dep, stay, cost, spot)
join public.hotel_zones z on z.property_id = 'd0000000-0000-4000-8000-000000000005' and z.name = v.zone;

-- Parts and materials: FAKE maintenance stock at Sample Hotel B (all editable).
insert into public.supply_items (property_id, name, unit, category, par_level, reorder_at, on_hand, cost_each, storage_spot, is_sample) values
  ('d0000000-0000-4000-8000-000000000005', 'PTAC filter', 'filters', 'parts', 20, 5, 12, 8.50, 'Maintenance room', true),
  ('d0000000-0000-4000-8000-000000000005', 'LED bulb (A19)', 'bulbs', 'parts', 40, 10, 30, 2.25, 'Maintenance room', true),
  ('d0000000-0000-4000-8000-000000000005', 'Toilet flapper', 'flappers', 'parts', 10, 3, 6, 6.00, 'Maintenance room', true);

-- Time clocks: FAKE charge rate for maintenance, and the sample maintenance tech uses the day clock.
insert into public.bill_rates (category_id, property_id, hourly_rate, is_sample) values
  ((select id from public.work_categories where slug = 'maintenance'), null, 65.00, true);
update public.people set uses_time_clock = true where id = 'b0000000-0000-4000-8000-000000000005';
