import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPayroll, laborCostByPropertyMonth, localDate, type PayRate, type PayShift, type WorkedJob } from "@bg/core";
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

const DAY = 86_400_000;
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/**
 * The day clock for payroll: who is on it, their shifts whose start (company time) falls in
 * [from, to], and the kinds of work each did, most first (minutes on project clocks, then jobs),
 * used to pick an hourly rate when they have no personal one.
 */
export async function loadPayrollClock(supabase: Db, from: string, to: string, jobs: WorkedJob[]) {
  const { data: people } = await supabase.from("people").select("id").eq("uses_time_clock", true).is("archived_at", null);
  const ids = (people ?? []).map((p) => p.id);
  if (ids.length === 0) return { people: new Set<string>(), shifts: [] as PayShift[], categories: new Map<string, string[]>() };
  const lo = new Date(Date.parse(`${from}T00:00:00Z`) - DAY).toISOString();
  const hi = new Date(Date.parse(`${to}T00:00:00Z`) + 2 * DAY).toISOString();
  const [{ data: shiftRows }, { data: entryRows }] = await Promise.all([
    supabase.from("shifts").select("id, person_id, started_at, ended_at").in("person_id", ids).is("archived_at", null)
      .gte("started_at", lo).lt("started_at", hi).order("started_at").limit(5000),
    supabase.from("time_entries").select("person_id, started_at, ended_at, jobs(category_id), items(category_id)").in("person_id", ids).is("archived_at", null)
      .not("ended_at", "is", null).gte("started_at", lo).lt("started_at", hi).limit(10000),
  ]);
  const shifts: PayShift[] = (shiftRows ?? [])
    .map((s) => ({ id: s.id, personId: s.person_id, startedAt: new Date(s.started_at), endedAt: s.ended_at ? new Date(s.ended_at) : null, day: localDate(new Date(s.started_at), TZ) }))
    .filter((s) => s.day >= from && s.day <= to);
  const weight = new Map<string, Map<string, number>>();
  const add = (person: string, cat: string | null | undefined, w: number) => {
    if (!cat) return;
    const m = weight.get(person) ?? new Map<string, number>();
    m.set(cat, (m.get(cat) ?? 0) + w);
    weight.set(person, m);
  };
  for (const e of entryRows ?? []) {
    add(e.person_id, one(e.jobs)?.category_id ?? one(e.items)?.category_id, (Date.parse(e.ended_at!) - Date.parse(e.started_at)) / 60_000);
  }
  // Jobs count after project-clock time (a tiny weight keeps them behind it).
  for (const j of jobs) if (j.personId) add(j.personId, j.categoryId, j.estimatedMinutes / 1e6);
  const categories = new Map<string, string[]>();
  for (const [person, m] of weight) categories.set(person, [...m.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c));
  return { people: new Set(ids), shifts, categories };
}

/** Payroll for a pay period: per-person lines and the exceptions to look at first. */
export async function computePayroll(supabase: Db, period: { starts_on: string; ends_on: string }) {
  const [jobs, rates, factor] = await Promise.all([
    loadCompletedJobs(supabase, period.starts_on, period.ends_on),
    loadRates(supabase),
    getSettingValue(supabase, "workforce.long_job_factor", 1.5),
  ]);
  const clock = await loadPayrollClock(supabase, period.starts_on, period.ends_on, jobs);
  const result = buildPayroll(jobs, rates, { longJobFactor: Number(factor) }, clock);
  return { ...result, jobs, shifts: clock.shifts };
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
    p_lines: lines.map((l) => ({ person_id: l.personId, jobs: l.jobs, minutes: l.minutes, amount: l.amount, job_ids: l.jobIds, pay_basis: l.basis, shift_ids: l.shiftIds })),
  });
  if (error) throw new Error(error.message);
  return { approved: true, people: lines.length };
}
