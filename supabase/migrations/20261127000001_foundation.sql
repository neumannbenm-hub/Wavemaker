-- =============================================================================
-- Foundation: helper schema, enums, guard triggers, audit log.
--
-- Plain-language summary:
--   * Every table gets the same standard setup through app.setup_table():
--     row-level security on, default grants revoked, no DELETE for anyone,
--     updated_at maintained, access-code check, and an audit trigger.
--   * Hard rule 3 (no door/lock/keybox codes) is enforced here by
--     app.contains_access_code() and the app.reject_access_codes() trigger.
--   * Hard rule 4 (nothing is hard-deleted) is enforced by app.prevent_delete().
-- =============================================================================

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- Tables created in public must not be readable by default. Each table grants
-- explicitly through app.setup_table().
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated, public;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema app revoke all on functions from public;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.app_role as enum (
  'owner', 'gm', 'hk_lead', 'cleaner', 'maintenance', 'contractor', 'hotel_staff'
);
create type public.business_unit as enum ('rental', 'hotel');
create type public.pms_system as enum ('ownerrez', 'cloudbeds', 'mews');
create type public.integration_system as enum (
  'ownerrez', 'cloudbeds', 'mews', 'turno', 'gmail', 'notion', 'waivo', 'indeed', 'payroll'
);
create type public.connection_mode as enum ('stub', 'api', 'mcp', 'browser');

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create function app.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Hard rule 4: no hard deletes. Archive with archived_at / archived_by.
-- ---------------------------------------------------------------------------
create function app.prevent_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Records are never deleted in this app. Archive % instead.', tg_table_name
    using errcode = 'P0004', hint = 'set archived_at and archived_by';
end $$;

-- ---------------------------------------------------------------------------
-- Hard rule 3: no door / lock / keybox codes.
-- Mirrors packages/core/src/access-codes.ts. Keep both in sync.
-- ---------------------------------------------------------------------------
create function app.contains_access_code(t text) returns boolean
language sql immutable set search_path = '' as $$
  select t is not null and (
    t ~* '\y(door|front\s*door|back\s*door|lock|keybox|key\s*box|lockbox|lock\s*box|keypad|key\s*pad|gate|entry|garage|smart\s*lock|access)\y[^\n0-9]{0,25}\y(code|pin|combo|combination|passcode)\y[^\n0-9]{0,15}#?[0-9]{3,8}\y'
    or t ~* '#?\y[0-9]{3,8}\y[^\n0-9]{0,20}\y(door|lock|keybox|lockbox|keypad|gate|entry|garage)\s*(code|pin|combo|combination)\y'
  )
$$;

create function app.is_blocked_code_field(field text) returns boolean
language sql immutable set search_path = '' as $$
  select field is not null
    and lower(field) not in ('cleaner_closet_code', 'wifi_password')
    and field ~* '(door|lock|keybox|key_box|lockbox|lock_box|keypad|gate|entry|garage|smartlock|smart_lock|access)[_ -]?(code|pin|combo|combination|passcode)'
$$;

-- Trigger: rejects any row whose text or JSON columns contain an access code.
-- TG_ARGV lists columns that are exempt (the dedicated closet-code / wifi fields).
create function app.reject_access_codes() returns trigger
language plpgsql set search_path = '' as $$
declare
  rec jsonb := to_jsonb(new);
  k text;
  v jsonb;
  exempt text[] := coalesce(tg_argv::text[], '{}');
begin
  for k, v in select * from jsonb_each(rec) loop
    continue when k = any(exempt) or v is null or v = 'null'::jsonb;
    if app.is_blocked_code_field(k) then
      raise exception 'Access codes cannot be stored (field "%" on %).', k, tg_table_name
        using errcode = 'P0003';
    end if;
    if jsonb_typeof(v) = 'string' then
      if app.contains_access_code(v #>> '{}') then
        raise exception 'This looks like a door, lock or keybox code (field "%" on %). Access codes cannot be stored.', k, tg_table_name
          using errcode = 'P0003';
      end if;
    elsif jsonb_typeof(v) in ('object', 'array') then
      if app.contains_access_code(v::text)
         or exists (
           select 1 from jsonb_path_query(v, 'strict $.**') as x(val)
           where jsonb_typeof(x.val) = 'object'
             and exists (select 1 from jsonb_object_keys(x.val) jk where app.is_blocked_code_field(jk))
         ) then
        raise exception 'This looks like an access code inside "%" on %. Access codes cannot be stored.', k, tg_table_name
          using errcode = 'P0003';
      end if;
    end if;
  end loop;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Audit log: every write by a human or an agent.
-- Agent runs set `select set_config('app.agent_run_id', '<uuid>', true)`.
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  actor_user_id uuid,
  actor_person_id uuid,
  actor_role text not null default coalesce(auth.jwt() ->> 'role', current_user),
  agent_run_id uuid,
  table_name text not null,
  record_id text,
  action text not null check (action in ('insert', 'update')),
  before jsonb,
  after jsonb,
  is_sample boolean not null default false
);
create index audit_log_table_record_idx on public.audit_log (table_name, record_id);
create index audit_log_occurred_idx on public.audit_log (occurred_at desc);

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

create function app.prevent_audit_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'The audit log cannot be changed or deleted.' using errcode = 'P0005';
end $$;
create trigger audit_log_immutable before update or delete on public.audit_log
  for each row execute function app.prevent_audit_change();
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function app.prevent_audit_change();

-- Person id for the signed-in user. Defined here so the audit trigger can use
-- it; the people table is created in the next migration.
create function app.current_person_id() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare pid uuid;
begin
  if to_regclass('public.people') is null then return null; end if;
  execute 'select id from public.people where user_id = $1 and archived_at is null limit 1'
    into pid using auth.uid();
  return pid;
end $$;

create function app.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  run_id text := nullif(current_setting('app.agent_run_id', true), '');
  rec jsonb := to_jsonb(new);
  old_rec jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  -- Restricted fields are never copied into the audit log; only the fact they changed.
  masked text[] := array['cleaner_closet_code', 'wifi_password'];
  m text;
begin
  foreach m in array masked loop
    if rec ? m then
      rec := rec || jsonb_build_object(m, case when rec ->> m is null then null else '[restricted]' end);
    end if;
    if old_rec ? m then
      old_rec := old_rec || jsonb_build_object(m,
        case when old_rec ->> m is null then null
             when old_rec ->> m is distinct from to_jsonb(new) ->> m then '[restricted, changed]'
             else '[restricted]' end);
    end if;
  end loop;
  insert into public.audit_log
    (actor_user_id, actor_person_id, agent_run_id, table_name, record_id, action, before, after, is_sample)
  values (
    auth.uid(),
    app.current_person_id(),
    run_id::uuid,
    tg_table_name,
    rec ->> 'id',
    lower(tg_op),
    old_rec,
    rec,
    coalesce((rec ->> 'is_sample')::boolean, false)
  );
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Standard setup applied to every table (CI checks that none are missed).
-- ---------------------------------------------------------------------------
create function app.setup_table(tbl regclass, code_exempt_columns text[] default '{}')
returns void language plpgsql set search_path = '' as $$
declare
  t text := tbl::text;
  n text := split_part(tbl::text, '.', 2);
begin
  if n = '' then n := t; end if;
  execute format('alter table %s enable row level security', t);
  execute format('revoke all on %s from anon, authenticated', t);
  execute format('grant select, insert, update on %s to authenticated', t);
  execute format('create trigger %I before update on %s for each row execute function app.set_updated_at()', n || '_updated_at', t);
  execute format('create trigger %I before delete on %s for each row execute function app.prevent_delete()', n || '_no_delete', t);
  execute format('create trigger %I before insert or update on %s for each row execute function app.reject_access_codes(%s)',
    n || '_no_access_codes', t,
    coalesce((select string_agg(quote_literal(c), ', ') from unnest(code_exempt_columns) c), ''));
  execute format('create trigger %I after insert or update on %s for each row execute function app.audit()', n || '_audit', t);
end $$;
revoke all on function app.setup_table(regclass, text[]) from public;
