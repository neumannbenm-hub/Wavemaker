import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPayroll, laborCostByPropertyMonth, localDate, type PayRate, type WorkedJob } from "@bg/core";
import type { Database } from "@bg/db";

type Db = SupabaseClient<Database>;
const TZ = "America/New_York";

export async function getSettingValue<T>(supabase: Db, key: string, fallback: T): Promise<T> {
  const { data } = await supabase.from("settings").select("value").eq("key", key).maybeSingle();
  return (data?.value as T | undefined) ?? fallback;
}

export async function loadRates(supabase: Db): Promise<PayRate[]> {
  const { data } = await supabase.from("pay_rates").select("*").is("archived_at", null);
  return (data ?? []).map((r) => ({
    id: r.id, personId: r.person_id, propertyId: r.property_id, jobKind: r.job_kind, categoryId: r.category_id, basis: r.basis as PayRate["basis"],
    amount: Number(r.amount), effectiveFrom: r.effective_from, effectiveTo: r.effective_to,
  }));
}

/** Completed jobs whose completion day (property time) falls in [from, to]. */
export async function loadCompletedJobs(supabase: Db, from: string, to: string): Promise<(WorkedJob & { propertyName: string })[]> {
  const { data } = await supabase
    .from("jobs")
    .select("id, title, kind, category_id, property_id, assignee_person_id, estimated_minutes, checked_in_at, checked_out_at, window_start, pay_amount, properties(name, timezone)")
    .eq("status", "completed").is("archived_at", null)
    .gte("window_start", new Date(new Date(`${from}T00:00:00Z`).getTime() - 3 * 86400_000).toISOString())
    .lt("window_start", new Date(new Date(`${to}T00:00:00Z`).getTime() + 2 * 86400_000).toISOString())
    .limit(5000);
  const worked = await workedMinutesByJob(supabase, (data ?? []).map((j) => j.id));
  return (data ?? []).map((j) => {
    const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
    const done = new Date(j.checked_out_at ?? j.window_start);
    return {
      id: j.id, title: j.title || j.kind, personId: j.assignee_person_id, propertyId: j.property_id, propertyName: p?.name ?? "",
      kind: j.kind, categoryId: j.category_id, day: localDate(done, p?.timezone ?? TZ), estimatedMinutes: j.estimated_minutes,
      checkedInAt: j.checked_in_at ? new Date(j.checked_in_at) : null, checkedOutAt: j.checked_out_at ? new Date(j.checked_out_at) : null,
      payAmount: j.pay_amount === null ? null : Number(j.pay_amount),
      workedMinutes: worked.get(j.id) ?? null,
    };
  }).filter((j) => j.day >= from && j.day <= to);
}

/** Time on task (start/pause/finish segments) per job, for the jobs that recorded it. */
export async function workedMinutesByJob(supabase: Db, jobIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < jobIds.length; i += 300) {
    const { data } = await supabase.from("time_entries").select("job_id, started_at, ended_at").in("job_id", jobIds.slice(i, i + 300)).not("ended_at", "is", null).is("archived_at", null);
    for (const t of data ?? []) {
      if (!t.job_id) continue;
      const m = (new Date(t.ended_at!).getTime() - new Date(t.started_at).getTime()) / 60_000;
      out.set(t.job_id, (out.get(t.job_id) ?? 0) + Math.max(0, m));
    }
  }
  return out;
}

/** Payroll for a pay period: per-person lines and the exceptions to look at first. */
export async function computePayroll(supabase: Db, period: { starts_on: string; ends_on: string }) {
  const [jobs, rates, factor] = await Promise.all([
    loadCompletedJobs(supabase, period.starts_on, period.ends_on),
    loadRates(supabase),
    getSettingValue(supabase, "workforce.long_job_factor", 1.5),
  ]);
  const result = buildPayroll(jobs, rates, { longJobFactor: Number(factor) });
  return { ...result, jobs };
}

/** Labor cost per property for a month (YYYY-MM), with forecast vs actual hours. */
export async function laborCostMonth(supabase: Db, month: string) {
  const from = `${month}-01`;
  const end = new Date(`${from}T12:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(0);
  const to = end.toISOString().slice(0, 10);
  const [jobs, rates, { data: planned }] = await Promise.all([
    loadCompletedJobs(supabase, from, to),
    loadRates(supabase),
    supabase.from("jobs").select("property_id, estimated_minutes, window_start, properties(timezone)")
      .is("archived_at", null).neq("status", "cancelled")
      .gte("window_start", new Date(new Date(`${from}T00:00:00Z`).getTime() - 86400_000).toISOString())
      .lt("window_start", new Date(new Date(`${to}T00:00:00Z`).getTime() + 2 * 86400_000).toISOString()).limit(5000),
  ]);
  const forecast = new Map<string, number>();
  for (const j of planned ?? []) {
    const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
    const d = localDate(new Date(j.window_start), p?.timezone ?? TZ);
    if (d < from || d > to) continue;
    forecast.set(j.property_id, (forecast.get(j.property_id) ?? 0) + j.estimated_minutes);
  }
  const rows = laborCostByPropertyMonth(jobs, rates).filter((r) => r.month === month);
  return { from, to, rows, forecast, jobs, rates };
}

/** Freeze hours and pay for a period (Owner only; the database checks too). */
export async function approvePeriodNow(supabase: Db, periodId: string) {
  const { data: period } = await supabase.from("pay_periods").select("id, starts_on, ends_on, status").eq("id", periodId).single();
  if (!period) throw new Error("Pay period not found.");
  const { lines } = await computePayroll(supabase, period);
  const { error } = await supabase.rpc("approve_pay_period", {
    p_period: periodId,
    p_lines: lines.map((l) => ({ person_id: l.personId, jobs: l.jobs, minutes: l.minutes, amount: l.amount, job_ids: l.jobIds })),
  });
  if (error) throw new Error(error.message);
  return { approved: true, people: lines.length };
}
