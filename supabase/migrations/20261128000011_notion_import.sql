-- =============================================================================
-- Notion import (Phase 1c). The worker calls app.import_property() once per
-- property, after the Owner approves the dry run. Everything for one property
-- happens in one transaction: if anything fails (for example a code slipped
-- into a section), nothing for that property is saved.
-- Service role only: signed-in users can't call it.
-- =============================================================================

create function app.import_property(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b jsonb := coalesce(p -> 'basics', '{}'::jsonb);
  existing uuid;
  g_id uuid;
  prop_id uuid;
  s jsonb;
  c jsonb;
  t public.section_templates;
  parsed jsonb;
  vid uuid;
  n_codes integer := 0;
  n_sections integer := 0;
begin
  select id into existing from public.properties where notion_page_id = p ->> 'notion_page_id';
  if existing is not null then
    return jsonb_build_object('status', 'skipped', 'reason', 'already imported', 'property_id', existing);
  end if;

  if nullif(p ->> 'group', '') is not null then
    select id into g_id from public.property_groups where name = p ->> 'group';
    if g_id is null then
      insert into public.property_groups (name, business_unit) values (p ->> 'group', 'rental') returning id into g_id;
    end if;
  end if;

  insert into public.properties (
    name, business_unit, group_id, address, timezone, pms_system, aliases, bedrooms, bathrooms, beds_summary,
    max_occupancy, floors, square_feet, year_built, parking, has_pool, has_hot_tub, pets, trash_day, min_max_nights,
    airbnb_url, vrbo_url, direct_booking_url, photos_url, notion_page_id, status, archived_at)
  values (
    p ->> 'name', 'rental', g_id, b ->> 'address', coalesce(p ->> 'timezone', 'America/Detroit'), 'ownerrez',
    coalesce(array(select jsonb_array_elements_text(b -> 'aliases')), '{}'),
    (b ->> 'bedrooms')::integer, (b ->> 'bathrooms')::numeric, b ->> 'beds_summary',
    (b ->> 'max_occupancy')::integer, (b ->> 'floors')::integer, (b ->> 'square_feet')::integer,
    (b ->> 'year_built')::integer, b ->> 'parking', (b ->> 'has_pool')::boolean, (b ->> 'has_hot_tub')::boolean,
    b ->> 'pets', b ->> 'trash_day', b ->> 'min_max_nights', b ->> 'airbnb_url', b ->> 'vrbo_url',
    b ->> 'direct_booking_url', b ->> 'photos_url', p ->> 'notion_page_id',
    case when (p ->> 'archived')::boolean then 'archived' else 'active' end,
    case when (p ->> 'archived')::boolean then now() end)
  returning id into prop_id;

  -- Standard sections, filled with what Notion had.
  for t in select * from public.section_templates where archived_at is null order by position loop
    select x into parsed from jsonb_array_elements(coalesce(p -> 'sections', '[]'::jsonb)) x where x ->> 'key' = t.section_key limit 1;
    insert into public.property_sections (property_id, section_key, title, position, audience, fields, body_md, source, source_ref)
    values (prop_id, t.section_key, t.title, t.position, coalesce(parsed ->> 'audience', t.audience),
            case when parsed is not null and jsonb_array_length(parsed -> 'fields') > 0 then parsed -> 'fields' else t.default_fields end,
            coalesce(parsed ->> 'body', ''),
            case when parsed is not null then 'notion' else 'template' end, p ->> 'notion_page_id');
    n_sections := n_sections + 1;
  end loop;
  -- Sections Notion had that aren't in the standard list.
  for s in select x from jsonb_array_elements(coalesce(p -> 'sections', '[]'::jsonb)) x
           where not exists (select 1 from public.section_templates t2 where t2.section_key = x ->> 'key') loop
    insert into public.property_sections (property_id, section_key, title, position, audience, fields, body_md, source, source_ref)
    values (prop_id, s ->> 'key', s ->> 'title', 500 + n_sections, coalesce(s ->> 'audience', 'managers'),
            coalesce(s -> 'fields', '[]'::jsonb), coalesce(s ->> 'body', ''), 'notion', p ->> 'notion_page_id');
    n_sections := n_sections + 1;
  end loop;

  -- Access codes: encrypted in Vault (hard rule 3).
  for c in select x from jsonb_array_elements(coalesce(p -> 'codes', '[]'::jsonb)) x loop
    vid := vault.create_secret(c ->> 'value', 'access-code:' || prop_id || ':' || gen_random_uuid(), 'Property access code (imported from Notion)');
    insert into public.property_access_codes (property_id, kind, label, location, vault_secret_id, source)
      values (prop_id, c ->> 'kind', left(c ->> 'label', 120), left(coalesce(c ->> 'location', ''), 200), vid, 'notion');
    n_codes := n_codes + 1;
  end loop;

  if p -> 'wifi' is not null and jsonb_typeof(p -> 'wifi') = 'object' then
    insert into public.property_access_info (property_id, wifi_network, wifi_password)
      values (prop_id, nullif(p -> 'wifi' ->> 'network', ''), nullif(p -> 'wifi' ->> 'password', ''));
  end if;

  insert into public.external_refs (system, entity_type, external_id, entity_id)
    values ('notion', 'property', p ->> 'notion_page_id', prop_id);

  return jsonb_build_object('status', 'created', 'property_id', prop_id, 'sections', n_sections, 'codes', n_codes);
end $$;
revoke all on function app.import_property(jsonb) from public, anon, authenticated;
grant execute on function app.import_property(jsonb) to service_role;

insert into public.settings (key, value, description, visible_to_all) values
  ('notion.properties_root_page_id', '""', 'The Notion page that holds every Property DNA page ("Property Management Properties"). Paste its link or ID.', false);
