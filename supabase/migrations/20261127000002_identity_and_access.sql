-- =============================================================================
-- People, properties, memberships and the row-level security helpers.
--
-- Plain-language summary:
--   * A person signs in with an email magic link (auth.users) and is linked to
--     one row in people.
--   * memberships say which role a person has where: at one property, at a
--     property group (for example "Sample Hotel A" or "Rentals"), or at all
--     properties.
--   * Every RLS policy uses app.has_role() / app.is_owner(), which read
--     memberships. Owners and all-property people must have passed MFA
--     (aal2) or they see nothing.
-- =============================================================================

create table public.people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id),
  kind text not null default 'human' check (kind in ('human', 'agent', 'vendor')),
  full_name text not null check (length(full_name) between 1 and 200),
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text,
  employment_type text check (employment_type in ('employee', 'contractor')),
  home_base text,
  active boolean not null default true,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index people_email_unique on public.people (lower(email)) where archived_at is null;
select app.setup_table('public.people');

create table public.property_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  business_unit public.business_unit not null,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.property_groups');

create table public.properties (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references public.property_groups (id),
  name text not null check (length(name) between 1 and 200),
  business_unit public.business_unit not null,
  address text,
  timezone text not null default 'America/New_York',
  pms_system public.pms_system,
  pms_property_id text,
  default_checkin_time time,
  default_checkout_time time,
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  notes text,
  status text not null default 'active' check (status in ('active', 'archived')),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint properties_archived_consistent check ((status = 'archived') = (archived_at is not null))
);
create unique index properties_pms_unique on public.properties (pms_system, pms_property_id)
  where pms_property_id is not null;
select app.setup_table('public.properties');

-- Archived properties are read-only and stay archived (hard rule 4).
create function app.archived_property_read_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'archived' then
    raise exception 'Property "%" is archived and read-only.', old.name using errcode = 'P0006';
  end if;
  return new;
end $$;
create trigger properties_archived_read_only before update on public.properties
  for each row execute function app.archived_property_read_only();

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id),
  role public.app_role not null,
  all_properties boolean not null default false,
  property_id uuid references public.properties (id),
  property_group_id uuid references public.property_groups (id),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint memberships_one_scope check (
    (all_properties::int + (property_id is not null)::int + (property_group_id is not null)::int) = 1
  ),
  constraint memberships_owner_is_global check (role <> 'owner' or all_properties)
);
create index memberships_person_idx on public.memberships (person_id) where archived_at is null;
select app.setup_table('public.memberships');

create table public.user_preferences (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null unique references public.people (id),
  language text not null default 'en' check (language in ('en', 'es')),
  timezone text not null default 'America/New_York',
  quiet_hours_start time default '21:00',
  quiet_hours_end time default '07:00',
  allow_urgent_during_quiet_hours boolean not null default false,
  daily_digest boolean not null default false,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.user_preferences');

-- ---------------------------------------------------------------------------
-- RLS helper functions (security definer so they can read memberships
-- without recursive policy checks). All return false when MFA is required
-- but the session has not passed it.
-- ---------------------------------------------------------------------------
create function app.mfa_required(p_person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.person_id = p_person and m.archived_at is null
      and (m.role = 'owner' or m.all_properties)
  )
$$;

create function app.mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.mfa_required(app.current_person_id())
      or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;

create function app.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.mfa_ok() and exists (
    select 1 from public.memberships m
    where m.person_id = app.current_person_id()
      and m.archived_at is null and m.role = 'owner' and m.all_properties
  )
$$;

-- Does the current user hold one of p_roles at this property?
-- p_roles null = any role.
create function app.has_role(p_property uuid, p_roles public.app_role[] default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.mfa_ok() and exists (
    select 1
    from public.memberships m
    left join public.properties pr on pr.id = p_property
    where m.person_id = app.current_person_id()
      and m.archived_at is null
      and (p_roles is null or m.role = any (p_roles))
      and (
        m.all_properties
        or m.property_id = p_property
        or (m.property_group_id is not null and m.property_group_id = pr.group_id)
      )
  )
$$;

create function app.has_group_access(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.mfa_ok() and exists (
    select 1 from public.memberships m
    where m.person_id = app.current_person_id() and m.archived_at is null
      and (
        m.all_properties
        or m.property_group_id = p_group
        or m.property_id in (select id from public.properties where group_id = p_group)
      )
  )
$$;

-- Managers (GM, housekeeping lead) can see the people who work where they manage.
create function app.can_see_person(p_person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.mfa_ok() and (
    p_person = app.current_person_id()
    or app.is_owner()
    or exists (
      select 1
      from public.memberships mine
      join public.memberships theirs on theirs.person_id = p_person and theirs.archived_at is null
      left join public.properties tp on tp.id = theirs.property_id
      where mine.person_id = app.current_person_id()
        and mine.archived_at is null
        and mine.role in ('gm', 'hk_lead')
        and (
          mine.all_properties
          or (mine.property_id is not null and mine.property_id = theirs.property_id)
          or (mine.property_group_id is not null
              and (mine.property_group_id = theirs.property_group_id or mine.property_group_id = tp.group_id))
        )
    )
  )
$$;

revoke all on function app.mfa_required(uuid), app.mfa_ok(), app.is_owner(),
  app.has_role(uuid, public.app_role[]), app.has_group_access(uuid), app.can_see_person(uuid),
  app.current_person_id() from public;
grant execute on function app.mfa_required(uuid), app.mfa_ok(), app.is_owner(),
  app.has_role(uuid, public.app_role[]), app.has_group_access(uuid), app.can_see_person(uuid),
  app.current_person_id() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------
create policy people_select on public.people for select to authenticated
  using (id = app.current_person_id() or app.can_see_person(id));
create policy people_insert on public.people for insert to authenticated
  with check (app.is_owner());
create policy people_update on public.people for update to authenticated
  using (app.is_owner()) with check (app.is_owner());

create policy property_groups_select on public.property_groups for select to authenticated
  using (app.has_group_access(id));
create policy property_groups_write on public.property_groups for insert to authenticated
  with check (app.is_owner());
create policy property_groups_update on public.property_groups for update to authenticated
  using (app.is_owner()) with check (app.is_owner());

create policy properties_select on public.properties for select to authenticated
  using (app.has_role(id));
create policy properties_insert on public.properties for insert to authenticated
  with check (app.is_owner());
create policy properties_update on public.properties for update to authenticated
  using (app.is_owner()) with check (app.is_owner());

create policy memberships_select on public.memberships for select to authenticated
  using (
    -- people always see their own memberships, so the app can tell them MFA is required
    person_id = app.current_person_id()
    or app.is_owner()
    or app.can_see_person(person_id)
  );
create policy memberships_insert on public.memberships for insert to authenticated
  with check (app.is_owner());
create policy memberships_update on public.memberships for update to authenticated
  using (app.is_owner()) with check (app.is_owner());

create policy user_preferences_select on public.user_preferences for select to authenticated
  using (person_id = app.current_person_id() or app.is_owner());
create policy user_preferences_insert on public.user_preferences for insert to authenticated
  with check (person_id = app.current_person_id() or app.is_owner());
create policy user_preferences_update on public.user_preferences for update to authenticated
  using (person_id = app.current_person_id() or app.is_owner())
  with check (person_id = app.current_person_id() or app.is_owner());

create policy audit_log_select on public.audit_log for select to authenticated
  using (app.is_owner());
