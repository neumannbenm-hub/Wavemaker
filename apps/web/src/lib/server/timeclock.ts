import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { localDate, type BillRate, type ClockEntry, type ClockPart, type ClockShift } from "@bg/core";
import type { Database } from "@bg/db";
import { getSettingValue } from "./workforce";

type Db = SupabaseClient<Database>;
export const CLOCK_TZ = "America/New_York";
const DAY = 86_400_000;
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/**
 * Everything the Time clock page and its CSV need for [from, to] (company days):
 * day clocks, project time (only in categories with the project clock on), parts, charge rates, rounding.
 */
export async function loadTimeClock(supabase: Db, from: string, to: string) {
  const lo = new Date(Date.parse(`${from}T00:00:00Z`) - DAY).toISOString();
  const hi = new Date(Date.parse(`${to}T00:00:00Z`) + 2 * DAY).toISOString();
  const inRange = (d: string) => d >= from && d <= to;

  const [{ data: shiftRows }, { data: entryRows }, { data: partRows }, { data: rateRows }, round] = await Promise.all([
    supabase.from("shifts").select("id, person_id, started_at, ended_at, source, note, people(full_name)")
      .is("archived_at", null).gte("started_at", lo).lt("started_at", hi).order("started_at").limit(5000),
    supabase.from("time_entries")
      .select("id, person_id, property_id, started_at, ended_at, source, note, job_id, item_id, people(full_name), properties(name, timezone), jobs(title, kind, billable, category_id, units(name), work_categories(name, project_clock)), items(title, billable, category_id, units(name), work_categories(name, project_clock))")
      .is("archived_at", null).gte("started_at", lo).lt("started_at", hi).order("started_at").limit(10000),
    supabase.from("work_order_parts").select("name, unit, quantity, cost, source, created_at, items(title), properties(name, timezone)")
      .is("archived_at", null).gte("created_at", lo).lt("created_at", hi).order("created_at").limit(5000),
    supabase.from("bill_rates").select("category_id, property_id, hourly_rate").is("archived_at", null),
    getSettingValue(supabase, "timeclock.round_up_minutes", 1),
  ]);

  const shifts: ClockShift[] = (shiftRows ?? [])
    .map((s) => ({ id: s.id, personId: s.person_id, personName: one(s.people)?.full_name ?? "", startedAt: new Date(s.started_at), endedAt: s.ended_at ? new Date(s.ended_at) : null, source: s.source, note: s.note }))
    .filter((s) => inRange(localDate(s.startedAt, CLOCK_TZ)));

  const entries: ClockEntry[] = [];
  for (const e of entryRows ?? []) {
    const job = one(e.jobs);
    const item = one(e.items);
    const work = job ?? item;
    const cat = one(work?.work_categories);
    if (!work || !cat?.project_clock) continue; // e.g. hotel room cleans when Cleaning has no project clock
    const prop = one(e.properties);
    const tz = prop?.timezone ?? CLOCK_TZ;
    const startedAt = new Date(e.started_at);
    if (!inRange(localDate(startedAt, tz))) continue;
    entries.push({
      id: e.id, personId: e.person_id, personName: one(e.people)?.full_name ?? "", propertyId: e.property_id, propertyName: prop?.name ?? "", timezone: tz,
      workType: job ? "job" : "work_order", workId: (e.job_id ?? e.item_id)!, workTitle: job ? (job.title || job.kind) : item!.title,
      unitName: one(work.units)?.name ?? null, categoryId: work.category_id, categoryName: cat.name ?? "", billable: work.billable,
      startedAt, endedAt: e.ended_at ? new Date(e.ended_at) : null, source: e.source, note: e.note,
    });
  }

  const parts: ClockPart[] = (partRows ?? []).map((p) => {
    const prop = one(p.properties);
    return { propertyName: prop?.name ?? "", timezone: prop?.timezone ?? CLOCK_TZ, workTitle: one(p.items)?.title ?? "", name: p.name, quantity: Number(p.quantity), unit: p.unit,
      cost: p.cost === null ? null : Number(p.cost), source: p.source, at: new Date(p.created_at) };
  }).filter((p) => inRange(localDate(p.at, p.timezone)));

  const rates: BillRate[] = (rateRows ?? []).map((r) => ({ categoryId: r.category_id, propertyId: r.property_id, hourlyRate: Number(r.hourly_rate) }));
  return { shifts, entries, parts, rates, roundUpMinutes: Math.max(1, Number(round) || 1) };
}
