-- =============================================================================
-- Phase 3: workforce planning.
--   * labor_standards: minutes per job type / hotel room type (business facts, editable)
--   * pay_rates: hourly or per-job, by person, property and job type (Owner only)
--   * pay_periods + payroll_lines: approved hours and pay, frozen on approval, exported to CSV
--   * coverage_days: forecast work vs available staff hours per area per day (worker-written)
--   * hiring_needs: suggestions only; nothing is ever posted from here
-- =============================================================================

-- Managers: Owner, or a GM / housekeeping lead anywhere.
create function app.is_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_owner() or (app.mfa_ok() and exists (
    select 1 from public.memberships m
    where m.person_id = app.current_person_id() and m.archived_at is null and m.role in ('gm', 'hk_lead')
  ))
$$;

-- Owner, or a GM / housekeeping lead whose access covers this property group.
create function app.manages_group(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_owner() or (app.mfa_ok() and exists (
    select 1 from public.memberships m
    where m.person_id = app.current_person_id() and m.archived_at is null and m.role in ('gm', 'hk_lead')
      and (m.all_properties or m.property_group_id = p_group
           or m.property_id in (select id from public.properties where group_id = p_group))
  ))
$$;
grant execute on function app.is_manager(), app.manages_group(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
create table public.labor_standards (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties (id), -- null = every property
  job_kind text not null check (job_kind in ('turnover', 'inspection', 'maintenance', 'winterization', 'seasonal', 'hk_room', 'other')),
  room_type text, -- hotels: null = any room type
  clean_type text check (clean_type in ('departure', 'stayover')),
  minutes integer not null check (minutes between 1 and 1440),
  notes text not null default '',
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index labor_standards_unique on public.labor_standards
  (coalesce(property_id, '00000000-0000-0000-0000-000000000000'::uuid), job_kind, coalesce(room_type, ''), coalesce(clean_type, ''))
  where archived_at is null;
select app.setup_table('public.labor_standards');
create policy labor_standards_select on public.labor_standards for select to authenticated using (app.is_manager());
create policy labor_standards_insert on public.labor_standards for insert to authenticated with check (app.is_owner());
create policy labor_standards_update on public.labor_standards for update to authenticated using (app.is_owner()) with check (app.is_owner());

insert into public.labor_standards (job_kind, clean_type, minutes, notes) values
  ('hk_room', 'departure', 30, 'Default: checkout clean, any hotel room. Change per hotel and room type.'),
  ('hk_room', 'stayover', 15, 'Default: stayover service, any hotel room.');

-- ---------------------------------------------------------------------------
create table public.pay_rates (
  id uuid primary key default gen_random_uuid(),
  person_id uuid references public.people (id), -- null = anyone
  property_id uuid references public.properties (id), -- null = any property
  job_kind text check (job_kind in ('turnover', 'inspection', 'maintenance', 'winterization', 'seasonal', 'hk_room', 'other')),
  basis text not null check (basis in ('hourly', 'per_job')),
  amount numeric(10, 2) not null check (amount >= 0 and amount <= 100000),
  effective_from date,
  effective_to date,
  notes text not null default '',
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pay_rates_dates check (effective_to is null or effective_from is null or effective_to >= effective_from)
);
select app.setup_table('public.pay_rates');
-- Pay is sensitive: the Owner sees all rates; each person sees only rates that name them.
create policy pay_rates_select on public.pay_rates for select to authenticated
  using (app.is_owner() or (person_id is not null and person_id = app.current_person_id()));
create policy pay_rates_insert on public.pay_rates for insert to authenticated with check (app.is_owner());
create policy pay_rates_update on public.pay_rates for update to authenticated using (app.is_owner()) with check (app.is_owner());

-- ---------------------------------------------------------------------------
create table public.pay_periods (
  id uuid primary key default gen_random_uuid(),
  starts_on date not null,
  ends_on date not null,
  status text not null default 'open' check (status in ('open', 'approved', 'exported')),
  approved_by uuid references public.people (id),
  approved_at timestamptz,
  exported_by uuid references public.people (id),
  exported_at timestamptz,
  notes text not null default '',
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pay_periods_order check (ends_on >= starts_on)
);
create unique index pay_periods_unique on public.pay_periods (starts_on, ends_on) where archived_at is null;
select app.setup_table('public.pay_periods');
create policy pay_periods_select on public.pay_periods for select to authenticated using (app.is_owner());
create policy pay_periods_insert on public.pay_periods for insert to authenticated with check (app.is_owner() and status = 'open');
-- Status changes go through approve_pay_period / mark_pay_period_exported only.
create policy pay_periods_update on public.pay_periods for update to authenticated
  using (app.is_owner() and status = 'open') with check (app.is_owner() and status = 'open');

create table public.payroll_lines (
  id uuid primary key default gen_random_uuid(),
  pay_period_id uuid not null references public.pay_periods (id),
  person_id uuid not null references public.people (id),
  employment_type text,
  jobs integer not null,
  minutes integer not null,
  amount numeric(12, 2) not null,
  job_ids uuid[] not null default '{}',
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (pay_period_id, person_id)
);
select app.setup_table('public.payroll_lines');
create policy payroll_lines_select on public.payroll_lines for select to authenticated
  using (app.is_owner() or person_id = app.current_person_id());
-- No insert/update policies: lines are written only by approve_pay_period.

-- Approve a period: freeze each person's hours and pay. Owner only, once.
create function public.approve_pay_period(p_period uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare per public.pay_periods; l jsonb;
begin
  if not app.is_owner() then raise exception 'Only the Owner approves payroll.' using errcode = '42501'; end if;
  select * into per from public.pay_periods where id = p_period and archived_at is null for update;
  if not found then raise exception 'Pay period not found.' using errcode = 'P0002'; end if;
  if per.status <> 'open' then raise exception 'This pay period is already approved.' using errcode = 'P0001'; end if;
  for l in select x from jsonb_array_elements(p_lines) x loop
    insert into public.payroll_lines (pay_period_id, person_id, employment_type, jobs, minutes, amount, job_ids, is_sample)
    values (p_period, (l ->> 'person_id')::uuid,
      (select employment_type from public.people where id = (l ->> 'person_id')::uuid),
      (l ->> 'jobs')::integer, (l ->> 'minutes')::integer, (l ->> 'amount')::numeric,
      coalesce((select array_agg(v::uuid) from jsonb_array_elements_text(l -> 'job_ids') v), '{}'), per.is_sample);
  end loop;
  update public.pay_periods set status = 'approved', approved_by = app.current_person_id(), approved_at = now() where id = p_period;
end $$;

create function public.mark_pay_period_exported(p_period uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then raise exception 'Only the Owner exports payroll.' using errcode = '42501'; end if;
  update public.pay_periods set status = 'exported', exported_by = app.current_person_id(), exported_at = now()
    where id = p_period and status in ('approved', 'exported');
  if not found then raise exception 'Approve the pay period before exporting it.' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.approve_pay_period(uuid, jsonb), public.mark_pay_period_exported(uuid) from public, anon;
grant execute on function public.approve_pay_period(uuid, jsonb), public.mark_pay_period_exported(uuid) to authenticated;

-- ---------------------------------------------------------------------------
create table public.coverage_days (
  id uuid primary key default gen_random_uuid(),
  property_group_id uuid not null references public.property_groups (id),
  day date not null,
  demand_minutes integer not null,
  available_minutes integer not null,
  capacity_minutes integer not null,
  gap_minutes integer not null,
  is_gap boolean not null default false,
  skills jsonb not null default '[]'::jsonb,
  by_property jsonb not null default '[]'::jsonb,
  decision_id uuid references public.decisions (id),
  computed_at timestamptz not null default now(),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_group_id, day)
);
select app.setup_table('public.coverage_days');
create policy coverage_days_select on public.coverage_days for select to authenticated using (app.manages_group(property_group_id));
-- Written only by the worker (service role).

create table public.hiring_needs (
  id uuid primary key default gen_random_uuid(),
  property_group_id uuid not null references public.property_groups (id),
  skill text not null default 'general',
  gap_days integer not null default 0,
  short_minutes integer not null default 0,
  window_start date,
  window_end date,
  reason text not null default '',
  source text not null default 'coverage' check (source in ('coverage', 'decision', 'manual')),
  status text not null default 'suggested' check (status in ('suggested', 'accepted', 'dismissed')),
  decided_by uuid references public.people (id),
  decided_at timestamptz,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index hiring_needs_open_unique on public.hiring_needs (property_group_id, skill) where status = 'suggested' and archived_at is null;
select app.setup_table('public.hiring_needs');
create policy hiring_needs_select on public.hiring_needs for select to authenticated using (app.manages_group(property_group_id));
create policy hiring_needs_insert on public.hiring_needs for insert to authenticated
  with check (app.manages_group(property_group_id) and status = 'suggested' and source in ('decision', 'manual'));
create policy hiring_needs_update on public.hiring_needs for update to authenticated
  using (app.is_owner()) with check (app.is_owner());

-- ---------------------------------------------------------------------------
insert into public.settings (key, value, description, visible_to_all) values
  ('workforce.horizon_days', '14', 'How many days ahead the labor forecast and coverage checks look.', false),
  ('workforce.target_utilization', '0.85', 'Share of available staff hours that can realistically be scheduled (the rest is travel and slack).', false),
  ('workforce.gap_threshold_minutes', '60', 'A shortfall smaller than this many minutes is not flagged as a coverage gap.', false),
  ('workforce.hiring_min_gap_days', '3', 'An area short on at least this many days in the forecast gets a hiring-need suggestion.', false),
  ('workforce.long_job_factor', '1.5', 'Payroll flags a job that took longer than its estimate times this factor.', false),
  ('workforce.pay_period_days', '14', 'Length of a pay period in days.', false),
  ('workforce.pay_period_anchor', '"2026-11-30"', 'Any day a pay period starts on; later periods follow every pay_period_days.', false),
  ('workforce.kind_skills', '{"turnover": "cleaning", "hk_room": "cleaning", "inspection": "inspection", "maintenance": "maintenance", "winterization": "winterization", "seasonal": "maintenance", "other": null}',
    'Which skill each job type needs when the job itself lists none (used for coverage by skill).', false);
