-- =============================================================================
-- Time clocks (Ben, 2026-12-08).
--   * Day clock (shifts): a person clocks in at the start of the day and out at
--     the end. That is their paid time, including driving and pickups between
--     jobs. People who use it are marked on their profile (uses_time_clock);
--     anyone starting a project clock is clocked in automatically if they forgot.
--   * Project clock: inside the day, a timer on each job or work order, so the
--     time can be charged to that property. Turned on per work category
--     (work_categories.project_clock); on for Maintenance to start.
--     Project time is kept in time_entries (the same table as hotel room
--     timers), which now holds either a job or a work order. One project timer
--     runs at a time per person; starting another pauses the first. Clocking
--     out, finishing or cancelling the work stops it.
--   * Charge rates (bill_rates): an hourly rate per work category, optionally
--     different for one property. Managers only; Owner sets them. Jobs and work
--     orders can be marked not billable (company time). Rounding is a setting.
--   * Managers fix a forgotten clock-out with a reason; the audit log keeps the
--     before and after. No location is recorded.
-- =============================================================================

-- ---------------------------------------------------------------- switches and flags
alter table public.work_categories add column project_clock boolean not null default false;
update public.work_categories set project_clock = true where slug = 'maintenance';

alter table public.jobs add column billable boolean not null default true;
alter table public.items add column billable boolean not null default true;

alter table public.people add column uses_time_clock boolean not null default false;
update public.people p set uses_time_clock = true
  where exists (select 1 from public.memberships m where m.person_id = p.id and m.role = 'maintenance' and m.archived_at is null);

insert into public.settings (key, value, description, visible_to_all) values
  ('timeclock.round_up_minutes', '1', 'When charging, round each block of project time up to this many minutes (1 = exact, 15 = quarter hours).', false);

-- ---------------------------------------------------------------- charge rates
create table public.bill_rates (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.work_categories (id),
  property_id uuid references public.properties (id), -- null = every property
  hourly_rate numeric(10, 2) not null check (hourly_rate between 0 and 10000),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index bill_rates_one_active on public.bill_rates
  (category_id, coalesce(property_id, '00000000-0000-0000-0000-000000000000'::uuid)) where archived_at is null;
select app.setup_table('public.bill_rates');

-- Owner, GMs and housekeeping leads (app.is_manager) see charge rates; field staff don't.

create policy bill_rates_select on public.bill_rates for select to authenticated using (app.is_manager());
create policy bill_rates_insert on public.bill_rates for insert to authenticated with check (app.is_owner());
create policy bill_rates_update on public.bill_rates for update to authenticated using (app.is_owner()) with check (app.is_owner());

-- ---------------------------------------------------------------- day clock
create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id),
  started_at timestamptz not null,
  ended_at timestamptz,
  source text not null default 'app' check (source in ('app', 'offline', 'auto', 'manager')),
  note text not null default '' check (length(note) <= 300),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shifts_order check (ended_at is null or ended_at >= started_at)
);
create unique index shifts_one_open on public.shifts (person_id) where ended_at is null and archived_at is null;
create index shifts_person_started on public.shifts (person_id, started_at);
create index shifts_started on public.shifts (started_at);
select app.setup_table('public.shifts');
create policy shifts_select on public.shifts for select to authenticated
  using (person_id = app.current_person_id() or app.manages_person(person_id));
revoke insert, update on public.shifts from authenticated;

-- ---------------------------------------------------------------- project clock (time_entries hold a job or a work order)
alter table public.time_entries alter column job_id drop not null;
alter table public.time_entries add column item_id uuid references public.items (id);
alter table public.time_entries add column note text not null default '' check (length(note) <= 300);
alter table public.time_entries add constraint time_entries_one_target check ((job_id is null) <> (item_id is null));
alter table public.time_entries drop constraint time_entries_source_check;
alter table public.time_entries add constraint time_entries_source_check check (source in ('app', 'offline', 'manager'));
create unique index time_entries_item_open on public.time_entries (item_id, person_id) where item_id is not null and ended_at is null and archived_at is null;
create index time_entries_item_idx on public.time_entries (item_id) where item_id is not null;
create index time_entries_person_started on public.time_entries (person_id, started_at);

-- Opens the day for a person if it isn't open yet (never overlapping the last shift).
create function app.ensure_shift(p_person uuid, p_at timestamptz, p_source text) returns void
language plpgsql security definer set search_path = '' as $$
declare last_end timestamptz; s public.people;
begin
  if exists (select 1 from public.shifts where person_id = p_person and ended_at is null and archived_at is null) then return; end if;
  select max(ended_at) into last_end from public.shifts where person_id = p_person and archived_at is null;
  select * into s from public.people where id = p_person;
  insert into public.shifts (person_id, started_at, source, is_sample)
    values (p_person, greatest(p_at, coalesce(last_end, p_at)), p_source, coalesce(s.is_sample, false));
end $$;
revoke all on function app.ensure_shift(uuid, timestamptz, text) from public, anon, authenticated;

create function public.clock_in(p_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.current_person_id();
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  perform app.ensure_shift(me, app.clamp_time(p_at), case when p_at is null then 'app' else 'offline' end);
end $$;

-- Clocking out also stops any timer still running.
create function public.clock_out(p_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.current_person_id(); t timestamptz := app.clamp_time(p_at);
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not exists (select 1 from public.shifts where person_id = me and ended_at is null and archived_at is null) then
    raise exception 'You aren''t clocked in.' using errcode = 'P0001';
  end if;
  update public.time_entries set ended_at = greatest(started_at, t)
    where person_id = me and ended_at is null and archived_at is null;
  update public.shifts set ended_at = greatest(started_at, t)
    where person_id = me and ended_at is null and archived_at is null;
end $$;

-- Start the project clock on a job or a work order (exactly one), assigned to me,
-- in a category with the project clock on. Clocks me in if I forgot; pauses any other timer of mine.
create function public.project_clock_start(p_job uuid default null, p_item uuid default null, p_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.current_person_id(); t timestamptz := app.clamp_time(p_at);
  v_prop uuid; v_cat uuid; v_status text; v_owner uuid; v_sample boolean; v_type text; v_on boolean;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if (p_job is null) = (p_item is null) then raise exception 'Pick one job or work order.' using errcode = '22023'; end if;
  if p_job is not null then
    select property_id, category_id, status, assignee_person_id, is_sample into v_prop, v_cat, v_status, v_owner, v_sample
      from public.jobs where id = p_job and archived_at is null for update;
    if not found or v_owner is distinct from me then raise exception 'This job isn''t assigned to you.' using errcode = '42501'; end if;
    if v_status not in ('scheduled', 'accepted', 'in_progress') then
      raise exception 'This job is % and can''t be timed.', replace(v_status, '_', ' ') using errcode = 'P0001';
    end if;
  else
    select property_id, category_id, status, owner_person_id, is_sample, type into v_prop, v_cat, v_status, v_owner, v_sample, v_type
      from public.items where id = p_item and archived_at is null for update;
    if not found or v_type <> 'work_order' or v_owner is distinct from me then
      raise exception 'This work order isn''t assigned to you.' using errcode = '42501';
    end if;
    if v_status not in ('open', 'in_progress', 'waiting') then
      raise exception 'This work order is % and can''t be timed.', replace(v_status, '_', ' ') using errcode = 'P0001';
    end if;
    if v_prop is null then raise exception 'This work order has no property to charge.' using errcode = 'P0001'; end if;
  end if;
  select project_clock into v_on from public.work_categories where id = v_cat;
  if not coalesce(v_on, false) then
    raise exception 'The project clock isn''t on for this type of work.' using errcode = 'P0001';
  end if;

  perform app.ensure_shift(me, t, 'auto');
  -- One project timer at a time.
  update public.time_entries set ended_at = greatest(started_at, t)
    where person_id = me and ended_at is null and archived_at is null
      and not coalesce(job_id = p_job, false) and not coalesce(item_id = p_item, false);
  if not exists (select 1 from public.time_entries where person_id = me and ended_at is null and archived_at is null
                   and (job_id = p_job or item_id = p_item)) then
    insert into public.time_entries (job_id, item_id, person_id, property_id, started_at, source, is_sample)
      values (p_job, p_item, me, v_prop, t, case when p_at is null then 'app' else 'offline' end, coalesce(v_sample, false));
  end if;
  if p_job is not null then
    update public.jobs set status = 'in_progress', checked_in_at = coalesce(checked_in_at, t) where id = p_job and status <> 'in_progress';
  else
    update public.items set status = 'in_progress' where id = p_item and status <> 'in_progress';
  end if;
end $$;

create function public.project_clock_pause(p_job uuid default null, p_item uuid default null, p_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.current_person_id();
begin
  if (p_job is null) = (p_item is null) then raise exception 'Pick one job or work order.' using errcode = '22023'; end if;
  update public.time_entries set ended_at = greatest(started_at, app.clamp_time(p_at))
    where person_id = me and ended_at is null and archived_at is null and (job_id = p_job or item_id = p_item);
end $$;

-- Finishing or cancelling the work stops its timers, whichever screen did it.
create function app.stop_timers_on_finish() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    if tg_table_name = 'jobs' and new.status in ('completed', 'cancelled') then
      update public.time_entries set ended_at = greatest(started_at, coalesce(new.checked_out_at, now()))
        where job_id = new.id and ended_at is null and archived_at is null;
    elsif tg_table_name = 'items' and new.status in ('done', 'cancelled') then
      update public.time_entries set ended_at = greatest(started_at, now())
        where item_id = new.id and ended_at is null and archived_at is null;
    end if;
  end if;
  return new;
end $$;
create trigger jobs_stop_timers after update of status on public.jobs for each row execute function app.stop_timers_on_finish();
create trigger items_stop_timers after update of status on public.items for each row execute function app.stop_timers_on_finish();

-- Managers correct a time (a forgotten clock-out, a timer left running), with a reason.
create function public.fix_clock_time(p_kind text, p_id uuid, p_started timestamptz, p_ended timestamptz, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_person uuid; v_prop uuid;
begin
  if p_kind not in ('shift', 'entry') then raise exception 'Unknown kind.' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why the time changed.' using errcode = '22023'; end if;
  if p_started is null or p_started > now() + interval '5 minutes' or (p_ended is not null and (p_ended < p_started or p_ended > now() + interval '5 minutes')) then
    raise exception 'Those times don''t work: the end must be after the start, and neither in the future.' using errcode = '22023';
  end if;
  if p_kind = 'shift' then
    select person_id into v_person from public.shifts where id = p_id and archived_at is null;
    if not found or not app.manages_person(v_person) then raise exception 'You can''t change this time.' using errcode = '42501'; end if;
    update public.shifts set started_at = p_started, ended_at = p_ended, source = 'manager', note = left(btrim(p_reason), 300) where id = p_id;
  else
    select person_id, property_id into v_person, v_prop from public.time_entries where id = p_id and archived_at is null;
    if not found or not (app.manages_person(v_person) or app.has_role(v_prop, app.manager_roles())) then
      raise exception 'You can''t change this time.' using errcode = '42501';
    end if;
    update public.time_entries set started_at = p_started, ended_at = p_ended, source = 'manager', note = left(btrim(p_reason), 300) where id = p_id;
  end if;
end $$;

revoke all on function public.clock_in(timestamptz), public.clock_out(timestamptz),
  public.project_clock_start(uuid, uuid, timestamptz), public.project_clock_pause(uuid, uuid, timestamptz),
  public.fix_clock_time(text, uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.clock_in(timestamptz), public.clock_out(timestamptz),
  public.project_clock_start(uuid, uuid, timestamptz), public.project_clock_pause(uuid, uuid, timestamptz),
  public.fix_clock_time(text, uuid, timestamptz, timestamptz, text) to authenticated;
