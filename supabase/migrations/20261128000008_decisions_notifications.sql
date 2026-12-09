-- =============================================================================
-- Phase 1: decisions (made in context, tracked centrally) and notifications.
--
-- Plain-language summary:
--   * A decision lives on its "home" record (a job, a claim, a supply order)
--     and is answered there. This table makes sure none get lost.
--   * Routing default (Ben): everything goes to the Owner. Delegation rules
--     can send given kinds to GMs at their properties later.
--   * Reminders and escalations are background jobs; every step is a
--     decision_event.
--   * notifications records every alert (text, push, email) with delivery
--     status. Texts carry only an alert and a link: no codes, no guest data.
-- =============================================================================

create table public.decisions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind ~ '^[a-z0-9_]+$'),
  title text not null check (length(title) between 1 and 300),
  context text not null default '',
  recommendation text not null default '',
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  home_entity_type text not null,
  home_entity_id uuid,
  linked jsonb not null default '[]'::jsonb,
  property_id uuid references public.properties (id),
  requested_by_person uuid references public.people (id),
  requested_by_agent text,
  agent_run_id uuid,
  assigned_role public.app_role,
  assigned_person uuid references public.people (id),
  urgency text not null default 'normal' check (urgency in ('low', 'normal', 'high', 'urgent')),
  due_at timestamptz,
  status text not null default 'open' check (status in ('open', 'answered', 'executed', 'expired', 'cancelled')),
  answer jsonb,
  answered_by uuid references public.people (id),
  answered_at timestamptz,
  execution_result jsonb,
  reminder_sent_at timestamptz,
  escalation_level integer not null default 0,
  escalated_at timestamptz,
  dedupe_key text,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index decisions_home_idx on public.decisions (home_entity_type, home_entity_id);
create index decisions_open_idx on public.decisions (assigned_person, status) where status = 'open';
create unique index decisions_dedupe_open on public.decisions (dedupe_key) where status = 'open' and dedupe_key is not null;
select app.setup_table('public.decisions');
-- Decisions are created and answered through functions (routing + audit).
revoke insert, update on public.decisions from authenticated;

create function app.can_answer_decision(d public.decisions) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_owner()
    or (d.assigned_person is not null and d.assigned_person = app.current_person_id() and app.mfa_ok())
    or (d.assigned_role is not null and d.property_id is not null and app.has_role(d.property_id, array[d.assigned_role]))
$$;
grant execute on function app.can_answer_decision(public.decisions) to authenticated, service_role;

create policy decisions_select on public.decisions for select to authenticated
  using (
    app.can_answer_decision(decisions)
    or requested_by_person = app.current_person_id()
    or (property_id is not null and app.has_role(property_id, array['gm', 'hk_lead']::public.app_role[]))
  );

create table public.decision_events (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null references public.decisions (id),
  event text not null check (event in ('requested', 'reminded', 'escalated', 'answered', 'executed', 'execution_failed', 'expired', 'cancelled', 'reassigned')),
  actor_person uuid,
  detail jsonb not null default '{}'::jsonb,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index decision_events_decision_idx on public.decision_events (decision_id, created_at);
select app.setup_table('public.decision_events');
revoke insert, update on public.decision_events from authenticated;
create policy decision_events_select on public.decision_events for select to authenticated
  using (exists (select 1 from public.decisions d where d.id = decision_id));

create table public.delegation_rules (
  id uuid primary key default gen_random_uuid(),
  decision_kind text not null,
  role public.app_role not null check (role in ('gm', 'hk_lead')),
  property_id uuid references public.properties (id),
  property_group_id uuid references public.property_groups (id),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.delegation_rules');
create policy delegation_rules_select on public.delegation_rules for select to authenticated using (app.is_owner());
create policy delegation_rules_insert on public.delegation_rules for insert to authenticated with check (app.is_owner());
create policy delegation_rules_update on public.delegation_rules for update to authenticated
  using (app.is_owner()) with check (app.is_owner());

-- The first active Owner (default assignee for everything, per Ben).
create function app.default_owner_person() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.person_id from public.memberships m join public.people p on p.id = m.person_id
  where m.role = 'owner' and m.all_properties and m.archived_at is null and p.archived_at is null and p.active
  order by m.created_at limit 1
$$;

-- Create a decision on its home record. Routing: a delegation rule for this
-- kind at this property sends it to that role; otherwise it goes to the Owner.
create function public.request_decision(
  p_kind text, p_title text, p_context text, p_recommendation text, p_options jsonb,
  p_home_entity_type text, p_home_entity_id uuid, p_property uuid,
  p_urgency text default 'normal', p_due_at timestamptz default null,
  p_linked jsonb default '[]'::jsonb, p_dedupe_key text default null, p_agent text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  rule public.delegation_rules;
  d_id uuid;
  is_service boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role' or auth.uid() is null;
begin
  if not is_service and (p_property is null or not app.has_role(p_property)) then
    raise exception 'You can''t raise a decision for this property.' using errcode = '42501';
  end if;
  if p_dedupe_key is not null then
    select id into d_id from public.decisions where dedupe_key = p_dedupe_key and status = 'open';
    if found then return d_id; end if;
  end if;
  select r.* into rule from public.delegation_rules r
    left join public.properties p on p.id = p_property
    where r.decision_kind = p_kind and r.archived_at is null
      and (r.property_id = p_property or (r.property_group_id is not null and r.property_group_id = p.group_id))
    limit 1;
  insert into public.decisions (kind, title, context, recommendation, options, home_entity_type, home_entity_id,
      property_id, urgency, due_at, linked, dedupe_key, requested_by_person, requested_by_agent,
      assigned_role, assigned_person, agent_run_id)
  values (p_kind, p_title, coalesce(p_context, ''), coalesce(p_recommendation, ''), coalesce(p_options, '[]'::jsonb),
      p_home_entity_type, p_home_entity_id, p_property, coalesce(p_urgency, 'normal'),
      coalesce(p_due_at, now() + interval '24 hours'), coalesce(p_linked, '[]'::jsonb), p_dedupe_key,
      app.current_person_id(), p_agent,
      case when rule.id is not null then rule.role else 'owner'::public.app_role end,
      case when rule.id is not null then null else app.default_owner_person() end,
      nullif(current_setting('app.agent_run_id', true), '')::uuid)
  returning id into d_id;
  insert into public.decision_events (decision_id, event, actor_person, detail)
    values (d_id, 'requested', app.current_person_id(), jsonb_build_object('agent', p_agent));
  return d_id;
end $$;

create function public.answer_decision(p_decision uuid, p_answer jsonb) returns public.decisions
language plpgsql security definer set search_path = '' as $$
declare d public.decisions;
begin
  select * into d from public.decisions where id = p_decision for update;
  if not found then raise exception 'Decision not found.' using errcode = 'P0002'; end if;
  if d.status <> 'open' then raise exception 'This decision was already answered.' using errcode = 'P0001'; end if;
  if not app.can_answer_decision(d) then raise exception 'You can''t answer this decision.' using errcode = '42501'; end if;
  update public.decisions
    set status = 'answered', answer = p_answer, answered_by = app.current_person_id(), answered_at = now()
    where id = d.id returning * into d;
  insert into public.decision_events (decision_id, event, actor_person, detail)
    values (d.id, 'answered', app.current_person_id(), p_answer);
  return d;
end $$;

create function public.record_decision_execution(p_decision uuid, p_ok boolean, p_result jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.decisions;
begin
  select * into d from public.decisions where id = p_decision;
  if not found or d.status <> 'answered' or (d.answered_by is distinct from app.current_person_id() and auth.uid() is not null) then
    raise exception 'Only the person who answered can record the result.' using errcode = '42501';
  end if;
  update public.decisions set status = case when p_ok then 'executed' else 'answered' end, execution_result = p_result
    where id = d.id;
  insert into public.decision_events (decision_id, event, actor_person, detail)
    values (d.id, case when p_ok then 'executed' else 'execution_failed' end, app.current_person_id(), p_result);
end $$;

-- Close decisions whose situation went away (e.g. the conflict was fixed by hand).
create function public.cancel_decision(p_decision uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.decisions;
begin
  select * into d from public.decisions where id = p_decision;
  if not found or d.status <> 'open' then return; end if;
  if auth.uid() is not null and not (app.can_answer_decision(d) or (d.property_id is not null and app.has_role(d.property_id, app.manager_roles()))) then
    raise exception 'You can''t cancel this decision.' using errcode = '42501';
  end if;
  update public.decisions set status = 'cancelled' where id = d.id;
  insert into public.decision_events (decision_id, event, actor_person, detail)
    values (d.id, 'cancelled', app.current_person_id(), jsonb_build_object('reason', p_reason));
end $$;

revoke all on function public.request_decision(text, text, text, text, jsonb, text, uuid, uuid, text, timestamptz, jsonb, text, text),
  public.answer_decision(uuid, jsonb), public.record_decision_execution(uuid, boolean, jsonb), public.cancel_decision(uuid, text)
  from public, anon;
grant execute on function public.request_decision(text, text, text, text, jsonb, text, uuid, uuid, text, timestamptz, jsonb, text, text),
  public.answer_decision(uuid, jsonb), public.record_decision_execution(uuid, boolean, jsonb), public.cancel_decision(uuid, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
create table public.sms_consents (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null unique references public.people (id),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  status text not null default 'pending' check (status in ('pending', 'opted_in', 'opted_out')),
  confirm_code_hash text,
  confirm_expires_at timestamptz,
  opted_in_at timestamptz,
  opted_out_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sms_consents_phone_idx on public.sms_consents (phone_e164);
select app.setup_table('public.sms_consents');
revoke insert, update on public.sms_consents from authenticated;
create policy sms_consents_select on public.sms_consents for select to authenticated
  using (person_id = app.current_person_id() or app.is_owner());

create table public.sms_consent_events (
  id uuid primary key default gen_random_uuid(),
  person_id uuid references public.people (id),
  phone_e164 text not null,
  event text not null check (event in ('requested', 'confirmed', 'opted_out', 'opted_in_by_reply', 'help', 'stopped_by_reply')),
  source text not null default 'app' check (source in ('app', 'sms_reply')),
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.sms_consent_events');
revoke insert, update on public.sms_consent_events from authenticated;
create policy sms_consent_events_select on public.sms_consent_events for select to authenticated
  using (person_id = app.current_person_id() or app.is_owner());

create table public.notification_preferences (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id),
  alert_type text not null check (alert_type in (
    'job_assigned', 'job_changed', 'urgent_problem', 'decision_new', 'decision_reminder', 'decision_escalation', 'integration_failure')),
  channels text[] not null default '{}' check (channels <@ array['sms', 'push', 'email']),
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (person_id, alert_type)
);
select app.setup_table('public.notification_preferences');
create policy notification_preferences_select on public.notification_preferences for select to authenticated
  using (person_id = app.current_person_id() or app.is_owner());
create policy notification_preferences_insert on public.notification_preferences for insert to authenticated
  with check (person_id = app.current_person_id() or app.is_owner());
create policy notification_preferences_update on public.notification_preferences for update to authenticated
  using (person_id = app.current_person_id() or app.is_owner())
  with check (person_id = app.current_person_id() or app.is_owner());

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id),
  alert_type text not null,
  channel text not null check (channel in ('sms', 'push', 'email', 'in_app')),
  title text not null,
  body text not null default '',
  link_path text,
  decision_id uuid references public.decisions (id),
  status text not null default 'queued' check (status in (
    'queued', 'held_quiet_hours', 'sent', 'delivered', 'failed', 'skipped_opted_out', 'skipped_no_channel', 'stub_logged')),
  provider_message_id text,
  error text,
  attempts integer not null default 0,
  send_after timestamptz not null default now(),
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notifications_person_idx on public.notifications (person_id, created_at desc);
create index notifications_provider_idx on public.notifications (provider_message_id) where provider_message_id is not null;
select app.setup_table('public.notifications');
revoke insert on public.notifications from authenticated;
create policy notifications_select on public.notifications for select to authenticated
  using (person_id = app.current_person_id() or app.is_owner());
-- People can only mark their own as read (column use enforced in the app; RLS limits rows).
create policy notifications_update on public.notifications for update to authenticated
  using (person_id = app.current_person_id()) with check (person_id = app.current_person_id());

create table public.short_links (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Za-z0-9]{10,16}$'),
  target_path text not null check (target_path ~ '^/[A-Za-z0-9/_?=&%.-]*$'),
  person_id uuid references public.people (id),
  expires_at timestamptz not null default now() + interval '7 days',
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select app.setup_table('public.short_links');
revoke insert, update on public.short_links from authenticated;
create policy short_links_select on public.short_links for select to authenticated using (person_id = app.current_person_id() or app.is_owner());

insert into public.settings (key, value, description, visible_to_all) values
  ('decisions.escalation_repeat_hours', '24', 'After escalating, remind again this many hours later.', false),
  ('notifications.default_channels', '{"job_assigned":["sms","push"],"job_changed":["sms","push"],"urgent_problem":["sms","push"],"decision_new":["push","email"],"decision_reminder":["push","email"],"decision_escalation":["sms","push","email"],"integration_failure":["push","email"]}',
   'Channels used when a person has not set their own preferences.', false),
  ('notifications.urgent_types', '["urgent_problem","decision_escalation"]', 'Alert types that may break quiet hours if the person allows it.', false);
