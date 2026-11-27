-- =============================================================================
-- Phase 1: people details, availability, time off, scheduling settings.
-- =============================================================================

alter table public.people
  add column skills text[] not null default '{}',
  add column home_latitude numeric(9, 6),
  add column home_longitude numeric(9, 6);

-- People may edit their own contact details (not their roles).
create function public.update_my_contact(p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.people set phone = nullif(btrim(p_phone), '') where id = app.current_person_id();
end $$;
revoke all on function public.update_my_contact(text) from public, anon;
grant execute on function public.update_my_contact(text) to authenticated;

-- Managers can see people at their properties; they can also add and edit
-- field staff there (Owner keeps full control).
create function app.manages_person(p_person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_owner() or (app.can_see_person(p_person) and exists (
    select 1 from public.memberships m
    where m.person_id = app.current_person_id() and m.archived_at is null and m.role in ('gm', 'hk_lead')
  ))
$$;
grant execute on function app.manages_person(uuid) to authenticated, service_role;

create table public.availability_rules (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id),
  weekday integer not null check (weekday between 0 and 6), -- 0 = Sunday
  start_time time not null,
  end_time time not null,
  effective_from date,
  effective_to date,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint availability_order check (end_time > start_time)
);
create index availability_person_idx on public.availability_rules (person_id) where archived_at is null;
select app.setup_table('public.availability_rules');
create policy availability_select on public.availability_rules for select to authenticated
  using (person_id = app.current_person_id() or app.can_see_person(person_id));
create policy availability_insert on public.availability_rules for insert to authenticated
  with check (person_id = app.current_person_id() or app.manages_person(person_id));
create policy availability_update on public.availability_rules for update to authenticated
  using (person_id = app.current_person_id() or app.manages_person(person_id))
  with check (person_id = app.current_person_id() or app.manages_person(person_id));

create table public.time_off (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null default '',
  status text not null default 'requested' check (status in ('requested', 'approved', 'denied', 'cancelled')),
  decided_by uuid,
  decided_at timestamptz,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint time_off_order check (ends_at > starts_at)
);
create index time_off_person_idx on public.time_off (person_id, starts_at);
select app.setup_table('public.time_off');
create policy time_off_select on public.time_off for select to authenticated
  using (person_id = app.current_person_id() or app.can_see_person(person_id));
create policy time_off_insert on public.time_off for insert to authenticated
  with check ((person_id = app.current_person_id() and status = 'requested') or app.manages_person(person_id));
create policy time_off_update on public.time_off for update to authenticated
  using (app.manages_person(person_id) or (person_id = app.current_person_id() and status = 'requested'))
  with check (app.manages_person(person_id) or (person_id = app.current_person_id() and status in ('requested', 'cancelled')));

insert into public.settings (key, value, description, visible_to_all) values
  ('scheduling.travel_buffer_minutes', '15', 'Extra minutes added between jobs at different properties.', false),
  ('scheduling.travel_speed_mph', '35', 'Average driving speed used for the straight-line travel-time estimate.', false),
  ('scheduling.road_factor', '1.3', 'Straight-line distance is multiplied by this to approximate road distance.', false),
  ('scheduling.default_turnover_minutes', '180', 'Turnover length when a property has no turnover time set.', false),
  ('scheduling.sync_horizon_days', '60', 'How many days ahead reservations and turnovers are kept in sync.', false);
