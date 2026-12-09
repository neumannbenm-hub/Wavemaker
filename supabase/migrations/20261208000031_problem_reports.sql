-- Problem reports from cleaners: what kind of problem (broken, damaged, missing, other), the job it
-- was reported from (every report, not only the first), and photos (attachments on the item).

alter table public.items
  add column problem_kind text check (problem_kind in ('broken', 'damaged', 'missing', 'other')),
  add column source_job_id uuid references public.jobs (id);
create index items_source_job_idx on public.items (source_job_id) where source_job_id is not null;

-- Same checks as before, plus the kind and the job. The old four-argument version is replaced;
-- calls without p_kind still work (it defaults to 'other').
drop function public.report_problem(uuid, text, text, boolean);
create function public.report_problem(p_job uuid, p_title text, p_body text, p_urgent boolean default false, p_kind text default 'other') returns uuid
language plpgsql security definer set search_path = '' as $$
declare j public.jobs; v_item uuid; hotel boolean; room text;
begin
  select * into j from public.jobs where id = p_job;
  if not found or (j.assignee_person_id is distinct from app.current_person_id() and not app.has_role(j.property_id)) then
    raise exception 'You can only report problems on your jobs.' using errcode = '42501';
  end if;
  if coalesce(p_kind, 'other') not in ('broken', 'damaged', 'missing', 'other') then
    raise exception 'Unknown kind of problem.' using errcode = '22023';
  end if;
  select business_unit = 'hotel' into hotel from public.properties where id = j.property_id;
  select name into room from public.units where id = j.unit_id;
  insert into public.items (type, title, body, priority, property_id, unit_id, category_id, created_by, source, problem_kind, source_job_id, is_sample)
    values (case when hotel then 'work_order' else 'ticket' end,
            case when hotel and room is not null then 'Room ' || room || ': ' || p_title else p_title end,
            coalesce(p_body, ''), case when p_urgent then 'urgent' else 'normal' end,
            j.property_id, j.unit_id, case when hotel then (select id from public.work_categories where slug = 'maintenance' and archived_at is null) end,
            app.current_person_id(), 'field_report', coalesce(p_kind, 'other'), j.id, j.is_sample)
    returning id into v_item;
  if j.item_id is null then update public.jobs set item_id = v_item where id = j.id; end if;
  return v_item;
end $$;
revoke all on function public.report_problem(uuid, text, text, boolean, text) from public, anon;
grant execute on function public.report_problem(uuid, text, text, boolean, text) to authenticated;
