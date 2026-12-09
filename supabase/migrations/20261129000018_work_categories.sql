-- =============================================================================
-- Work categories (Ben): every job belongs to a category such as Cleaning,
-- Maintenance or Inspection. The list is a business fact, so it is editable
-- (Owner): name, color, the skill it needs and a default length.
-- Turnovers and hotel room cleans are filed under Cleaning automatically.
-- =============================================================================

create table public.work_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null check (slug ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (length(btrim(name)) between 1 and 60),
  color text not null default 'slate' check (color in ('slate', 'blue', 'green', 'amber', 'red', 'violet')),
  skill text check (skill is null or skill ~ '^[a-z0-9_ ]{1,40}$'),
  default_minutes integer check (default_minutes is null or default_minutes between 5 and 1440),
  sort integer not null default 100,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index work_categories_slug_unique on public.work_categories (slug) where archived_at is null;
create unique index work_categories_name_unique on public.work_categories (lower(name)) where archived_at is null;
select app.setup_table('public.work_categories');
create policy work_categories_select on public.work_categories for select to authenticated using (true);
create policy work_categories_insert on public.work_categories for insert to authenticated with check (app.is_owner());
create policy work_categories_update on public.work_categories for update to authenticated using (app.is_owner()) with check (app.is_owner());

insert into public.work_categories (slug, name, color, skill, default_minutes, sort) values
  ('cleaning', 'Cleaning', 'blue', 'cleaning', 180, 10),
  ('maintenance', 'Maintenance', 'amber', 'maintenance', 120, 20),
  ('inspection', 'Inspection', 'green', 'inspection', 60, 30),
  ('landscaping', 'Landscaping', 'green', 'landscaping', 120, 40),
  ('pool_hot_tub', 'Pool & hot tub', 'violet', 'pool', 60, 50),
  ('seasonal', 'Seasonal & winterization', 'slate', 'winterization', 240, 60),
  ('other', 'Other', 'slate', null, 60, 90);

-- The system job type each category creates when a job is added by hand.
create function app.kind_for_category(p_category uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case c.slug
    when 'inspection' then 'inspection' when 'maintenance' then 'maintenance'
    when 'seasonal' then 'seasonal' else 'other' end
  from public.work_categories c where c.id = p_category
$$;

-- The default category for a system job type (generated turnovers, hotel cleans, Turno, …).
create function app.category_for_kind(p_kind text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.work_categories
  where archived_at is null and slug = case p_kind
    when 'turnover' then 'cleaning' when 'hk_room' then 'cleaning'
    when 'inspection' then 'inspection' when 'maintenance' then 'maintenance'
    when 'winterization' then 'seasonal' when 'seasonal' then 'seasonal' else 'other' end
  limit 1
$$;
grant execute on function app.kind_for_category(uuid), app.category_for_kind(text) to authenticated, service_role;

alter table public.jobs add column category_id uuid references public.work_categories (id);
update public.jobs set category_id = app.category_for_kind(kind) where category_id is null;

create function app.job_default_category() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.category_id is null then new.category_id := app.category_for_kind(new.kind); end if;
  return new;
end $$;
create trigger jobs_default_category before insert on public.jobs
  for each row execute function app.job_default_category();
create index jobs_category_idx on public.jobs (category_id) where archived_at is null;

-- Pay rates can apply to a category (instead of, or as well as, a system job type).
alter table public.pay_rates add column category_id uuid references public.work_categories (id);
