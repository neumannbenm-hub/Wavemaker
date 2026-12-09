-- =============================================================================
-- Tickets, supplies, claims and vendors (screens first; AI agents come last).
--   * Tickets are items of type 'ticket' (the shared items model), now with a
--     work category, a vendor, a cost and a resolved time.
--   * Vendors and their documents (insurance, W-9, contracts) with expiry dates.
--   * Supplies per property, and supply orders that each cover ONE property
--     (hard rule 5, enforced by a trigger). Orders are drafts until approved.
--   * Damage claims with evidence and a deadline. A claim can't be marked filed
--     without a recorded human approval (hard rule 7, enforced by a constraint).
-- =============================================================================

-- ---------------------------------------------------------------- vendors
create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  services text[] not null default '{}',
  contact_name text,
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text,
  website text check (website is null or website ~* '^https?://'),
  service_area text,
  notes text not null default '',
  preferred boolean not null default false,
  active boolean not null default true,
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vendors_name_unique on public.vendors (lower(name)) where archived_at is null;
select app.setup_table('public.vendors');
create policy vendors_select on public.vendors for select to authenticated using (app.is_manager());
create policy vendors_insert on public.vendors for insert to authenticated with check (app.is_manager());
create policy vendors_update on public.vendors for update to authenticated using (app.is_manager()) with check (app.is_manager());

create table public.vendor_documents (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id),
  kind text not null check (kind in ('insurance', 'w9', 'license', 'contract', 'other')),
  title text not null check (length(btrim(title)) between 1 and 200),
  expires_on date,
  file_path text,
  content_type text,
  reminded_at timestamptz,
  uploaded_by uuid default app.current_person_id(),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vendor_documents_vendor_idx on public.vendor_documents (vendor_id) where archived_at is null;
select app.setup_table('public.vendor_documents');
create policy vendor_documents_select on public.vendor_documents for select to authenticated using (app.is_manager());
create policy vendor_documents_insert on public.vendor_documents for insert to authenticated with check (app.is_manager());
create policy vendor_documents_update on public.vendor_documents for update to authenticated using (app.is_manager()) with check (app.is_manager());

-- Vendor files live in the private bucket under one fixed folder; only managers can read or add them.
create policy attachments_bucket_vendor_read on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = 'f0f0f0f0-0000-4000-8000-0000000000ad' and app.is_manager());
create policy attachments_bucket_vendor_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = 'f0f0f0f0-0000-4000-8000-0000000000ad' and app.is_manager());

-- ---------------------------------------------------------------- tickets
alter table public.items
  add column category_id uuid references public.work_categories (id),
  add column vendor_id uuid references public.vendors (id),
  add column cost numeric(10, 2) check (cost is null or cost between 0 and 1000000),
  add column resolved_at timestamptz,
  add column job_id uuid references public.jobs (id);

create function app.item_resolved_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'done' and (old.status is distinct from 'done') then new.resolved_at := now();
  elsif new.status <> 'done' then new.resolved_at := null;
  end if;
  return new;
end $$;
create trigger items_resolved_at before update on public.items for each row execute function app.item_resolved_at();

-- Claims and vendor docs can carry attachments too.
alter table public.attachments drop constraint attachments_entity_type_check;
alter table public.attachments add constraint attachments_entity_type_check
  check (entity_type in ('checklist_run_item', 'item', 'job', 'property', 'claim'));

-- ---------------------------------------------------------------- supplies
create table public.supply_items (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  name text not null check (length(btrim(name)) between 1 and 120),
  unit text not null default 'each' check (length(unit) between 1 and 40),
  par_level integer not null check (par_level between 0 and 100000),
  reorder_at integer not null check (reorder_at between 0 and 100000),
  on_hand integer not null default 0 check (on_hand between 0 and 100000),
  storage_spot text,
  source text, -- where it's usually bought (a store or a link)
  counted_at timestamptz,
  counted_by uuid references public.people (id),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint supply_reorder_below_par check (reorder_at <= par_level)
);
create unique index supply_items_unique on public.supply_items (property_id, lower(name)) where archived_at is null;
select app.setup_table('public.supply_items');
create policy supply_items_select on public.supply_items for select to authenticated using (app.has_role(property_id));
create policy supply_items_insert on public.supply_items for insert to authenticated with check (app.has_role(property_id, app.manager_roles()));
create policy supply_items_update on public.supply_items for update to authenticated
  using (app.has_role(property_id, app.manager_roles())) with check (app.has_role(property_id, app.manager_roles()));

create table public.supply_orders (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  status text not null default 'draft' check (status in ('draft', 'approved', 'ordered', 'received', 'cancelled')),
  approved_by uuid references public.people (id),
  approved_at timestamptz,
  ordered_at timestamptz,
  received_at timestamptz,
  notes text not null default '',
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint supply_orders_approved check (status in ('draft', 'cancelled') or approved_at is not null)
);
-- One open draft per property at a time.
create unique index supply_orders_one_draft on public.supply_orders (property_id) where status = 'draft' and archived_at is null;
select app.setup_table('public.supply_orders');
create policy supply_orders_select on public.supply_orders for select to authenticated using (app.has_role(property_id, app.manager_roles()));
-- Status changes go through the functions below.
revoke insert, update on public.supply_orders from authenticated;

create table public.supply_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.supply_orders (id),
  supply_item_id uuid not null references public.supply_items (id),
  name text not null,
  unit text not null,
  quantity integer not null check (quantity between 1 and 100000),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index supply_order_lines_unique on public.supply_order_lines (order_id, supply_item_id) where archived_at is null;
select app.setup_table('public.supply_order_lines');
create policy supply_order_lines_select on public.supply_order_lines for select to authenticated
  using (exists (select 1 from public.supply_orders o where o.id = order_id and app.has_role(o.property_id, app.manager_roles())));
revoke insert, update on public.supply_order_lines from authenticated;

-- Hard rule 5: every line belongs to an item of the order's own property.
create function app.supply_line_same_property() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select property_id from public.supply_orders where id = new.order_id)
     is distinct from (select property_id from public.supply_items where id = new.supply_item_id) then
    raise exception 'Each supply order covers one property only.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger supply_order_lines_same_property before insert or update on public.supply_order_lines
  for each row execute function app.supply_line_same_property();

-- Bring the property's draft order in line with what is low: one line per low item,
-- topping it back up to par. Items no longer low drop off; an empty draft is cancelled.
create function app.refresh_supply_draft(p_property uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_order uuid; low_count integer;
begin
  select count(*) into low_count from public.supply_items
    where property_id = p_property and archived_at is null and on_hand <= reorder_at and par_level > on_hand;
  select id into v_order from public.supply_orders where property_id = p_property and status = 'draft' and archived_at is null;
  if low_count = 0 then
    if v_order is not null then
      update public.supply_order_lines set archived_at = now() where order_id = v_order and archived_at is null;
      update public.supply_orders set status = 'cancelled', notes = 'Nothing is low any more.' where id = v_order;
    end if;
    return null;
  end if;
  if v_order is null then
    insert into public.supply_orders (property_id, is_sample)
      values (p_property, coalesce((select is_sample from public.properties where id = p_property), false))
      returning id into v_order;
  end if;
  -- Archive lines for items that are no longer low.
  update public.supply_order_lines l set archived_at = now()
    where l.order_id = v_order and l.archived_at is null
      and not exists (select 1 from public.supply_items s where s.id = l.supply_item_id and s.archived_at is null and s.on_hand <= s.reorder_at and s.par_level > s.on_hand);
  -- Add or update lines for low items.
  insert into public.supply_order_lines (order_id, supply_item_id, name, unit, quantity, is_sample)
    select v_order, s.id, s.name, s.unit, s.par_level - s.on_hand, s.is_sample
    from public.supply_items s
    where s.property_id = p_property and s.archived_at is null and s.on_hand <= s.reorder_at and s.par_level > s.on_hand
  on conflict (order_id, supply_item_id) where archived_at is null
    do update set quantity = excluded.quantity, name = excluded.name, unit = excluded.unit;
  return v_order;
end $$;

-- Recount: anyone working at the property (a cleaner during a turnover, a manager) can record what's on hand.
create function public.count_supply(p_item uuid, p_on_hand integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.supply_items;
begin
  select * into s from public.supply_items where id = p_item and archived_at is null;
  if not found then raise exception 'Supply item not found.' using errcode = 'P0002'; end if;
  if not app.has_role(s.property_id) then raise exception 'You don''t work at this property.' using errcode = '42501'; end if;
  if p_on_hand < 0 or p_on_hand > 100000 then raise exception 'Enter a count between 0 and 100000.' using errcode = '22023'; end if;
  update public.supply_items set on_hand = p_on_hand, counted_at = now(), counted_by = app.current_person_id() where id = p_item;
  return app.refresh_supply_draft(s.property_id);
end $$;

create function public.refresh_supply_order(p_property uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_role(p_property, app.manager_roles()) then raise exception 'Managers only.' using errcode = '42501'; end if;
  return app.refresh_supply_draft(p_property);
end $$;

-- Approve, mark ordered, mark received (adds to on hand), or cancel. Managers of that property.
create function public.set_supply_order_status(p_order uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.supply_orders;
begin
  select * into o from public.supply_orders where id = p_order for update;
  if not found then raise exception 'Order not found.' using errcode = 'P0002'; end if;
  if not app.has_role(o.property_id, app.manager_roles()) then raise exception 'Managers of this property only.' using errcode = '42501'; end if;
  if not ((o.status = 'draft' and p_status in ('approved', 'cancelled'))
       or (o.status = 'approved' and p_status in ('ordered', 'cancelled'))
       or (o.status = 'ordered' and p_status = 'received')) then
    raise exception 'An order that is % can''t become %.', o.status, p_status using errcode = 'P0001';
  end if;
  update public.supply_orders set status = p_status,
    approved_by = case when p_status = 'approved' then app.current_person_id() else approved_by end,
    approved_at = case when p_status = 'approved' then now() else approved_at end,
    ordered_at = case when p_status = 'ordered' then now() else ordered_at end,
    received_at = case when p_status = 'received' then now() else received_at end
  where id = p_order;
  if p_status = 'received' then
    update public.supply_items s set on_hand = least(100000, s.on_hand + l.quantity), counted_at = now(), counted_by = app.current_person_id()
      from public.supply_order_lines l where l.order_id = p_order and l.archived_at is null and l.supply_item_id = s.id;
  end if;
end $$;
revoke all on function public.count_supply(uuid, integer), public.refresh_supply_order(uuid), public.set_supply_order_status(uuid, text) from public, anon;
grant execute on function public.count_supply(uuid, integer), public.refresh_supply_order(uuid), public.set_supply_order_status(uuid, text) to authenticated;
revoke all on function app.refresh_supply_draft(uuid) from public, anon, authenticated;
grant execute on function app.refresh_supply_draft(uuid) to service_role;

-- ---------------------------------------------------------------- claims
create table public.claims (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id),
  reservation_id uuid references public.reservations (id),
  job_id uuid references public.jobs (id),
  platform text not null check (platform in ('waivo', 'airbnb', 'vrbo', 'other')),
  title text not null check (length(btrim(title)) between 1 and 200),
  description text not null default '',
  amount numeric(10, 2) not null default 0 check (amount between 0 and 1000000),
  incident_date date,
  checkout_date date,
  deadline_on date,
  status text not null default 'draft'
    check (status in ('draft', 'ready', 'approved', 'filed', 'paid', 'denied', 'closed', 'cancelled')),
  approved_by uuid references public.people (id),
  approved_at timestamptz,
  filed_by uuid references public.people (id),
  filed_at timestamptz,
  external_ref text,
  outcome_amount numeric(10, 2) check (outcome_amount is null or outcome_amount between 0 and 1000000),
  created_by uuid references public.people (id) default app.current_person_id(),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Hard rule 7: no filing (or outcome) without a recorded human approval.
  constraint claims_filing_needs_approval check (status not in ('approved', 'filed', 'paid', 'denied') or (approved_at is not null and approved_by is not null))
);
create index claims_property_idx on public.claims (property_id) where archived_at is null;
select app.setup_table('public.claims');
create policy claims_select on public.claims for select to authenticated using (app.has_role(property_id, app.manager_roles()));
create policy claims_insert on public.claims for insert to authenticated
  with check (app.has_role(property_id, app.manager_roles()) and status = 'draft' and approved_at is null and filed_at is null);
-- Direct edits only while not yet approved; approval and filing go through the functions below.
create policy claims_update on public.claims for update to authenticated
  using (app.has_role(property_id, app.manager_roles()) and status in ('draft', 'ready'))
  with check (app.has_role(property_id, app.manager_roles()) and status in ('draft', 'ready', 'cancelled') and approved_at is null and filed_at is null);

create table public.claim_evidence (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.claims (id),
  attachment_id uuid references public.attachments (id),
  kind text not null default 'photo' check (kind in ('photo', 'receipt', 'message', 'note', 'other')),
  note text not null default '',
  added_by uuid default app.current_person_id(),
  is_sample boolean not null default false,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index claim_evidence_unique on public.claim_evidence (claim_id, attachment_id) where archived_at is null and attachment_id is not null;
select app.setup_table('public.claim_evidence');
create policy claim_evidence_select on public.claim_evidence for select to authenticated
  using (exists (select 1 from public.claims c where c.id = claim_id and app.has_role(c.property_id, app.manager_roles())));
create policy claim_evidence_insert on public.claim_evidence for insert to authenticated
  with check (exists (select 1 from public.claims c where c.id = claim_id and c.status in ('draft', 'ready') and app.has_role(c.property_id, app.manager_roles())));
create policy claim_evidence_update on public.claim_evidence for update to authenticated
  using (exists (select 1 from public.claims c where c.id = claim_id and c.status in ('draft', 'ready') and app.has_role(c.property_id, app.manager_roles())))
  with check (true);

-- Approve (Owner or the property's GM, recorded), then file, then record the outcome.
create function public.approve_claim(p_claim uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.claims;
begin
  select * into c from public.claims where id = p_claim for update;
  if not found then raise exception 'Claim not found.' using errcode = 'P0002'; end if;
  if not (app.is_owner() or app.has_role(c.property_id, array['gm']::public.app_role[])) then
    raise exception 'Only the Owner or the property''s GM approves claims.' using errcode = '42501';
  end if;
  if c.status not in ('draft', 'ready') then raise exception 'This claim was already approved.' using errcode = 'P0001'; end if;
  if c.amount <= 0 then raise exception 'Add the claim amount first.' using errcode = 'P0001'; end if;
  update public.claims set status = 'approved', approved_by = app.current_person_id(), approved_at = now() where id = p_claim;
end $$;

create function public.set_claim_outcome(p_claim uuid, p_status text, p_external_ref text default null, p_outcome_amount numeric default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.claims;
begin
  select * into c from public.claims where id = p_claim for update;
  if not found then raise exception 'Claim not found.' using errcode = 'P0002'; end if;
  if not app.has_role(c.property_id, app.manager_roles()) then raise exception 'Managers of this property only.' using errcode = '42501'; end if;
  if c.approved_at is null then raise exception 'A person must approve this claim before it is filed.' using errcode = 'P0001'; end if;
  if not ((c.status = 'approved' and p_status = 'filed') or (c.status = 'filed' and p_status in ('paid', 'denied'))
       or (c.status in ('paid', 'denied') and p_status = 'closed')) then
    raise exception 'A claim that is % can''t become %.', c.status, p_status using errcode = 'P0001';
  end if;
  update public.claims set status = p_status,
    filed_by = case when p_status = 'filed' then app.current_person_id() else filed_by end,
    filed_at = case when p_status = 'filed' then now() else filed_at end,
    external_ref = coalesce(nullif(btrim(p_external_ref), ''), external_ref),
    outcome_amount = coalesce(p_outcome_amount, outcome_amount)
  where id = p_claim;
end $$;
revoke all on function public.approve_claim(uuid), public.set_claim_outcome(uuid, text, text, numeric) from public, anon;
grant execute on function public.approve_claim(uuid), public.set_claim_outcome(uuid, text, text, numeric) to authenticated;

-- ---------------------------------------------------------------- settings
insert into public.settings (key, value, description, visible_to_all) values
  ('claims.deadline_days', '{"airbnb": 14, "waivo": 14, "vrbo": 14, "other": 30}', 'Days after checkout to file a damage claim, per platform. Check each platform''s current rules.', false),
  ('claims.remind_days_before', '3', 'Remind about an unfiled claim this many days before its deadline.', false),
  ('vendors.remind_days_before_expiry', '30', 'Remind about a vendor document (insurance, license…) this many days before it expires.', false);

-- New alert types: vendor documents expiring, claim deadlines (email by default).
alter table public.notification_preferences drop constraint notification_preferences_alert_type_check;
alter table public.notification_preferences add constraint notification_preferences_alert_type_check check (alert_type in (
  'job_assigned', 'job_changed', 'urgent_problem', 'decision_new', 'decision_reminder', 'decision_escalation', 'integration_failure',
  'vendor_document_expiring', 'claim_deadline'));
update public.settings set value = value || '{"vendor_document_expiring": ["email"], "claim_deadline": ["push", "email"]}'::jsonb
  where key = 'notifications.default_channels';
