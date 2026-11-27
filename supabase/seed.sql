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
  ('a0000000-0000-4000-8000-000000000007'::uuid, 'frontdesk1@sample.test')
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

-- Obviously fake closet code and wifi (allowed fields only).
insert into public.property_access_info (property_id, wifi_network, wifi_password, cleaner_closet_code, cleaner_closet_location, is_sample) values
  ('d0000000-0000-4000-8000-000000000001', 'SampleLakeview-Guest', 'sample-wifi-pass', 'SAMPLE-0000', 'Garage, left shelf', true);
