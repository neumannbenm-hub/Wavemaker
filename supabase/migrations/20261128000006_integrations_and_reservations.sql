-- =============================================================================
-- Phase 1a: integration framework tables and the reservations mirror.
--
-- Plain-language summary:
--   * reservations is a READ-ONLY copy of bookings from OwnerRez, Cloudbeds
--     and Mews. Only the sync worker writes it. No payment data, no codes.
--   * external_refs links our records to outside ids so every sync is
--     idempotent (running it twice changes nothing).
--   * integration_runs / integration_writes / sync_conflicts / dead_letters
--     feed the integration health panel.
--   * import_runs records Notion imports (dry runs and the real import).
-- =============================================================================

create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  unit_id uuid references public.units (id),
  system public.pms_system not null,
  external_id text not null,
  check_in date not null,
  check_out date not null,
  check_in_time time,
  check_out_time time,
  status text not null check (status in ('booked', 'tentative', 'canceled', 'blocked')),
  guest_name text,
  guest_count integer check (guest_count between 0 and 1000),
  source_updated_at timestamptz,
  last_synced_at timestamptz not null default now(),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (system, external_id),
  constraint reservations_dates check (check_out > check_in)
);
create index reservations_property_dates_idx on public.reservations (property_id, check_in, check_out);
select app.setup_table('public.reservations');
-- Mirror only: people never edit reservations in the app.
revoke insert, update on public.reservations from authenticated;
-- Guest names are visible to managers and hotel staff, not to field staff.
create policy reservations_select on public.reservations for select to authenticated
  using (app.has_role(property_id, array['owner', 'gm', 'hk_lead', 'hotel_staff']::public.app_role[]));

alter table public.jobs
  add constraint jobs_reservation_out_fk foreign key (reservation_out_id) references public.reservations (id),
  add constraint jobs_reservation_in_fk foreign key (reservation_in_id) references public.reservations (id);
create unique index jobs_one_turnover_per_checkout on public.jobs (reservation_out_id)
  where kind = 'turnover' and archived_at is null;

create table public.external_refs (
  id uuid primary key default gen_random_uuid(),
  system text not null,
  entity_type text not null,
  external_id text not null,
  entity_id uuid not null,
  last_synced_at timestamptz not null default now(),
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (system, entity_type, external_id)
);
select app.setup_table('public.external_refs');
revoke insert, update on public.external_refs from authenticated;
create policy external_refs_select on public.external_refs for select to authenticated using (app.is_owner());

create table public.integration_runs (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid references public.integration_connections (id),
  system text not null,
  kind text not null check (kind in ('poll', 'webhook', 'backfill', 'write', 'import', 'health')),
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed', 'partial')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  records_read integer not null default 0,
  records_changed integer not null default 0,
  error_count integer not null default 0,
  retries integer not null default 0,
  summary jsonb not null default '{}'::jsonb,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index integration_runs_conn_idx on public.integration_runs (connection_id, started_at desc);
select app.setup_table('public.integration_runs');
revoke insert, update on public.integration_runs from authenticated;
create policy integration_runs_select on public.integration_runs for select to authenticated using (app.is_owner());

create table public.integration_writes (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid references public.integration_connections (id),
  system text not null,
  entity_type text not null,
  entity_id uuid,
  payload jsonb not null default '{}'::jsonb,
  decision_id uuid,
  result text not null default 'pending' check (result in ('pending', 'succeeded', 'failed', 'blocked')),
  error text,
  triggered_by_person uuid,
  agent_run_id uuid,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint integration_writes_never_ownerrez check (system <> 'ownerrez')
);
select app.setup_table('public.integration_writes');
revoke insert, update on public.integration_writes from authenticated;
create policy integration_writes_select on public.integration_writes for select to authenticated using (app.is_owner());

create table public.sync_conflicts (
  id uuid primary key default gen_random_uuid(),
  system text not null,
  entity_type text not null,
  entity_id uuid,
  external_id text,
  property_id uuid references public.properties (id),
  field text not null,
  ours jsonb,
  theirs jsonb,
  resolution text check (resolution in ('took_theirs', 'kept_ours', 'merged', 'dismissed')),
  resolved_by uuid,
  resolved_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.sync_conflicts');
revoke insert on public.sync_conflicts from authenticated;
create policy sync_conflicts_select on public.sync_conflicts for select to authenticated
  using (app.is_owner() or (property_id is not null and app.has_role(property_id, array['gm']::public.app_role[])));
create policy sync_conflicts_update on public.sync_conflicts for update to authenticated
  using (app.is_owner() or (property_id is not null and app.has_role(property_id, array['gm']::public.app_role[])))
  with check (app.is_owner() or (property_id is not null and app.has_role(property_id, array['gm']::public.app_role[])));

create table public.dead_letters (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid references public.integration_connections (id),
  system text not null,
  payload jsonb not null default '{}'::jsonb,
  error text not null,
  attempts integer not null default 1,
  resolved_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.dead_letters');
revoke insert, update on public.dead_letters from authenticated;
create policy dead_letters_select on public.dead_letters for select to authenticated using (app.is_owner());

-- Notion imports: a dry run produces a report; the Owner approves it; the
-- real import runs once from that same report.
create table public.import_runs (
  id uuid primary key default gen_random_uuid(),
  system text not null default 'notion',
  mode text not null check (mode in ('dry_run', 'apply')),
  status text not null default 'queued' check (status in ('queued', 'running', 'ready', 'applied', 'failed')),
  requested_by uuid,
  approved_by uuid,
  approved_at timestamptz,
  dry_run_id uuid references public.import_runs (id),
  -- The report never contains code values: codes are listed by label with the value masked.
  report jsonb not null default '{}'::jsonb,
  error text,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.import_runs');
revoke insert, update on public.import_runs from authenticated;
create policy import_runs_select on public.import_runs for select to authenticated using (app.is_owner());

-- Integration health on each connection, refreshed by the worker.
alter table public.integration_connections
  add column error_rate numeric(5, 4),
  add column rate_limit_remaining integer,
  add column last_run_at timestamptz;
