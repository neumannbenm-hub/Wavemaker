-- Payroll from the day clock: people who use the day clock are paid for their
-- clocked hours (shifts) at their hourly rate, so time between jobs is paid.
-- Approved lines record which pay basis was used and which shifts were frozen.

alter table public.payroll_lines
  add column pay_basis text not null default 'jobs' check (pay_basis in ('jobs', 'day_clock')),
  add column shift_ids uuid[] not null default '{}';

-- Same signature and checks as before; now also stores pay_basis and shift_ids.
create or replace function public.approve_pay_period(p_period uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare per public.pay_periods; l jsonb;
begin
  if not app.is_owner() then raise exception 'Only the Owner approves payroll.' using errcode = '42501'; end if;
  select * into per from public.pay_periods where id = p_period and archived_at is null for update;
  if not found then raise exception 'Pay period not found.' using errcode = 'P0002'; end if;
  if per.status <> 'open' then raise exception 'This pay period is already approved.' using errcode = 'P0001'; end if;
  for l in select x from jsonb_array_elements(p_lines) x loop
    insert into public.payroll_lines (pay_period_id, person_id, employment_type, jobs, minutes, amount, job_ids, pay_basis, shift_ids, is_sample)
    values (p_period, (l ->> 'person_id')::uuid,
      (select employment_type from public.people where id = (l ->> 'person_id')::uuid),
      (l ->> 'jobs')::integer, (l ->> 'minutes')::integer, (l ->> 'amount')::numeric,
      coalesce((select array_agg(v::uuid) from jsonb_array_elements_text(l -> 'job_ids') v), '{}'),
      coalesce(l ->> 'pay_basis', 'jobs'),
      coalesce((select array_agg(v::uuid) from jsonb_array_elements_text(l -> 'shift_ids') v), '{}'),
      per.is_sample);
  end loop;
  update public.pay_periods set status = 'approved', approved_by = app.current_person_id(), approved_at = now() where id = p_period;
end $$;
revoke all on function public.approve_pay_period(uuid, jsonb) from public, anon;
grant execute on function public.approve_pay_period(uuid, jsonb) to authenticated;
