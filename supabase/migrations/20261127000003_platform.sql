-- =============================================================================
-- Platform: feature flags, settings, property access info (closet code and
-- wifi), integration connections and the encrypted credential store.
--
-- Plain-language summary:
--   * Integration credentials are stored in Supabase Vault (encrypted). Our
--     tables keep only the Vault id. Only the Owner can save or replace a
--     credential, and nobody can read it back through the app; only the
--     server-side worker can decrypt it (hard rule 11).
--   * OwnerRez can never have writes enabled (check constraint, hard rule 1).
--   * Every outside-write switch starts OFF (hard rule 8).
-- =============================================================================

create table public.feature_flags (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_.]+$'),
  enabled boolean not null default false,
  description text not null default '',
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.feature_flags');

create policy feature_flags_select on public.feature_flags for select to authenticated using (true);
create policy feature_flags_insert on public.feature_flags for insert to authenticated with check (app.is_owner());
create policy feature_flags_update on public.feature_flags for update to authenticated
  using (app.is_owner()) with check (app.is_owner());

-- Business facts are configuration, not code (prompt rule 8).
create table public.settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_.]+$'),
  value jsonb not null,
  description text not null default '',
  visible_to_all boolean not null default false,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.settings');

create policy settings_select on public.settings for select to authenticated
  using (visible_to_all or app.is_owner());
create policy settings_insert on public.settings for insert to authenticated with check (app.is_owner());
create policy settings_update on public.settings for update to authenticated
  using (app.is_owner()) with check (app.is_owner());

-- ---------------------------------------------------------------------------
-- Property access info. The ONLY place a cleaner closet code or wifi password
-- may be stored. Door, lock and keybox codes are never allowed anywhere.
-- Visibility: Owner, and GM / housekeeping lead / cleaner / maintenance /
-- contractor roles at that property. (Phase 1 narrows cleaners and
-- contractors to properties where they have an assigned job.)
-- ---------------------------------------------------------------------------
create table public.property_access_info (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null unique references public.properties (id),
  wifi_network text,
  wifi_password text,
  cleaner_closet_code text check (cleaner_closet_code is null or length(cleaner_closet_code) <= 32),
  cleaner_closet_location text,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.property_access_info', array['wifi_password', 'cleaner_closet_code']);

create policy property_access_info_select on public.property_access_info for select to authenticated
  using (app.has_role(property_id, array['owner', 'gm', 'hk_lead', 'cleaner', 'maintenance', 'contractor']::public.app_role[]));
create policy property_access_info_insert on public.property_access_info for insert to authenticated
  with check (app.has_role(property_id, array['owner', 'gm']::public.app_role[]));
create policy property_access_info_update on public.property_access_info for update to authenticated
  using (app.has_role(property_id, array['owner', 'gm']::public.app_role[]))
  with check (app.has_role(property_id, array['owner', 'gm']::public.app_role[]));

-- ---------------------------------------------------------------------------
-- Integrations
-- ---------------------------------------------------------------------------
create table public.integration_credentials (
  id uuid primary key default gen_random_uuid(),
  system public.integration_system not null,
  kind text not null check (kind in ('api_key', 'oauth_token', 'mcp_token', 'browser_login')),
  label text not null default '',
  vault_secret_id uuid not null unique,
  saved_by uuid,
  rotated_at timestamptz,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.integration_credentials');
-- Metadata only (never the secret). Rows are written only by the function below.
revoke insert, update on public.integration_credentials from authenticated;
create policy integration_credentials_select on public.integration_credentials for select to authenticated
  using (app.is_owner());

create table public.integration_connections (
  id uuid primary key default gen_random_uuid(),
  system public.integration_system not null,
  scope_property_id uuid references public.properties (id),
  scope_label text not null default 'All properties',
  mode public.connection_mode not null default 'stub',
  credential_id uuid references public.integration_credentials (id),
  mcp_server_url text,
  writes_enabled boolean not null default false,
  sync_schedule text,
  health_status text not null default 'not_configured'
    check (health_status in ('not_configured', 'healthy', 'degraded', 'failing', 'needs_login')),
  last_success_at timestamptz,
  last_error text,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Hard rule 1: OwnerRez can never write, in any mode.
  constraint ownerrez_never_writes check (system <> 'ownerrez' or writes_enabled = false)
);
create unique index integration_connections_scope_unique
  on public.integration_connections (system, scope_property_id) nulls not distinct
  where archived_at is null;
select app.setup_table('public.integration_connections');

create policy integration_connections_select on public.integration_connections for select to authenticated
  using (app.is_owner());
create policy integration_connections_insert on public.integration_connections for insert to authenticated
  with check (app.is_owner());
create policy integration_connections_update on public.integration_connections for update to authenticated
  using (app.is_owner()) with check (app.is_owner());

-- ---------------------------------------------------------------------------
-- Credential store (Supabase Vault). Owner-only, write-only from the app.
-- ---------------------------------------------------------------------------
create function public.save_integration_credential(
  p_connection_id uuid,
  p_kind text,
  p_secret text,
  p_label text default ''
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  conn public.integration_connections;
  cred public.integration_credentials;
  vault_id uuid;
begin
  if not app.is_owner() then
    raise exception 'Only the Owner (signed in with MFA) can save credentials.' using errcode = '42501';
  end if;
  if p_secret is null or length(p_secret) < 4 or length(p_secret) > 20000 then
    raise exception 'Credential is empty or too long.' using errcode = '22023';
  end if;
  select * into conn from public.integration_connections where id = p_connection_id and archived_at is null;
  if not found then
    raise exception 'Integration connection not found.' using errcode = 'P0002';
  end if;

  if conn.credential_id is not null then
    select * into cred from public.integration_credentials where id = conn.credential_id;
    perform vault.update_secret(cred.vault_secret_id, p_secret);
    update public.integration_credentials
      set rotated_at = now(), kind = p_kind, label = coalesce(nullif(p_label, ''), label),
          saved_by = app.current_person_id()
      where id = cred.id;
    return cred.id;
  end if;

  vault_id := vault.create_secret(
    p_secret,
    'integration:' || conn.system || ':' || conn.id || ':' || gen_random_uuid(),
    'Integration credential for ' || conn.system || ' (' || conn.scope_label || ')'
  );
  insert into public.integration_credentials (system, kind, label, vault_secret_id, saved_by)
    values (conn.system, p_kind, coalesce(p_label, ''), vault_id, app.current_person_id())
    returning * into cred;
  update public.integration_connections set credential_id = cred.id where id = conn.id;
  return cred.id;
end $$;
revoke all on function public.save_integration_credential(uuid, text, text, text) from public, anon;
grant execute on function public.save_integration_credential(uuid, text, text, text) to authenticated;

-- Decrypt a credential. Server-side only: the worker (service_role) may call
-- it; signed-in users and the browser never can.
create function app.read_integration_credential(p_credential_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select ds.decrypted_secret
  from public.integration_credentials c
  join vault.decrypted_secrets ds on ds.id = c.vault_secret_id
  where c.id = p_credential_id and c.archived_at is null
$$;
revoke all on function app.read_integration_credential(uuid) from public, anon, authenticated;
grant execute on function app.read_integration_credential(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Defaults for a fresh install (configuration, not sample data).
-- ---------------------------------------------------------------------------
insert into public.integration_connections (system, mode, scope_label)
select s, 'stub', 'All properties'
from unnest(enum_range(null::public.integration_system)) s;

insert into public.feature_flags (key, enabled, description) values
  ('agents.enabled', false, 'Turn on the AI agent panels (needs XAI_API_KEY).'),
  ('sms.live', false, 'Send real text messages. Keep off until A2P 10DLC registration is approved; until then texts go to the stub log.'),
  ('email.live', false, 'Send real notification emails through Resend.');

insert into public.settings (key, value, description, visible_to_all) values
  ('decisions.reminder_at_fraction', '0.5', 'Send a reminder when this fraction of the time to the due date has passed.', false),
  ('decisions.escalate_at_due', 'true', 'Escalate an unanswered decision to the Owner at its due time.', false),
  ('decisions.default_assignee', '"owner"', 'Who gets new decisions by default.', false),
  ('notifications.default_quiet_hours', '{"start": "21:00", "end": "07:00"}', 'Default quiet hours in each person''s time zone.', true),
  ('agents.freddy.morning_brief_cron', '"30 7 * * 1-5"', 'Freddy''s morning brief (America/New_York).', false),
  ('agents.freddy.loop_check_cron', '"0 16 * * 1-5"', 'Freddy''s afternoon loop check (America/New_York).', false),
  ('agents.monthly_spend_cap_usd', '50', 'Stop scheduled agent runs once this month''s AI spend reaches this amount.', false);
