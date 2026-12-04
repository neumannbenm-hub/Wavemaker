import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requestStats, requestsBy, summarize, zonedTimeToUtc } from "@bg/core";
import type { Database } from "@bg/db";
import { loadLabor } from "./hotel-ops";
import { typeName } from "./guest-requests";

type Db = SupabaseClient<Database>;
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

/** One hotel's report for the `days` days ending today: housekeeping, quality, maintenance, guest requests, supplies. */
export async function loadHotelReport(supabase: Db, propertyId: string, days: number, now: Date) {
  const labor = await loadLabor(supabase, propertyId, days, now);
  if (!labor) return null;
  const tz = labor.hotel.timezone ?? "America/New_York";
  const from = labor.range[0]!;
  const to = labor.range.at(-1)!;
  const start = zonedTimeToUtc(from, "00:00", tz).toISOString();
  const end = new Date(zonedTimeToUtc(to, "00:00", tz).getTime() + 86400_000).toISOString();
  const [{ data: ins }, { data: opened }, { data: closed }, { data: openNow }, { data: asks }] = await Promise.all([
    supabase.from("inspections").select("score, passed, reclean_job_id").eq("property_id", propertyId).is("archived_at", null).gte("inspected_at", start).lt("inspected_at", end),
    supabase.from("items").select("id, pm_plan_id").eq("property_id", propertyId).eq("type", "work_order").is("archived_at", null).gte("created_at", start).lt("created_at", end),
    supabase.from("items").select("id, created_at, resolved_at, cost, parts_cost, labor_minutes").eq("property_id", propertyId).eq("type", "work_order").eq("status", "done").is("archived_at", null).gte("resolved_at", start).lt("resolved_at", end),
    supabase.from("items").select("id, blocks_room").eq("property_id", propertyId).eq("type", "work_order").in("status", ["open", "in_progress", "waiting"]).is("archived_at", null),
    supabase.from("guest_requests").select("status, routes_to, created_at, due_at, done_at, guest_request_types(name, name_i18n)").eq("property_id", propertyId).is("archived_at", null).gte("created_at", start).lt("created_at", end),
  ]);
  const quality = summarize("all", (ins ?? []).map((i) => ({ score: Number(i.score), passed: i.passed, attendant: null, inspector: null, roomType: null })));
  const closeHours = (closed ?? []).filter((c) => c.resolved_at).map((c) => (new Date(c.resolved_at!).getTime() - new Date(c.created_at).getTime()) / 3600_000);
  const reqRows = (asks ?? []).map((r) => ({ status: r.status, routesTo: r.routes_to, createdAt: new Date(r.created_at), dueAt: new Date(r.due_at), doneAt: r.done_at ? new Date(r.done_at) : null,
    typeName: typeName(one(r.guest_request_types as { name: string; name_i18n: unknown } | null)) }));
  return {
    hotel: labor.hotel, from, to, days,
    housekeeping: { occupied: labor.total.occupied, cleans: labor.total.cleans, hours: Math.round(labor.total.minutes / 6) / 10, minutesPerOccupied: labor.total.minutesPerOccupied,
      laborCost: labor.total.cost, costPerOccupied: labor.total.costPerOccupied, target: labor.target, unpriced: labor.unpriced, people: labor.byPerson },
    quality: { inspections: quality.count, passRate: quality.count ? quality.passRate : null, avgScore: quality.count ? quality.avgScore : null, recleans: (ins ?? []).filter((i) => i.reclean_job_id).length },
    maintenance: {
      opened: (opened ?? []).length, planned: (opened ?? []).filter((o) => o.pm_plan_id).length, closed: (closed ?? []).length,
      avgHoursToClose: closeHours.length ? Math.round((closeHours.reduce((a, b) => a + b, 0) / closeHours.length) * 10) / 10 : null,
      cost: Math.round((closed ?? []).reduce((s, c) => s + Number(c.cost ?? 0) + Number(c.parts_cost ?? 0), 0) * 100) / 100,
      partsCost: Math.round((closed ?? []).reduce((s, c) => s + Number(c.parts_cost ?? 0), 0) * 100) / 100,
      openNow: (openNow ?? []).length, holdingRooms: (openNow ?? []).filter((o) => o.blocks_room).length,
    },
    requests: { ...requestStats(reqRows, now), byType: requestsBy(reqRows, "typeName", now) },
    supplies: { cost: labor.total.supplyCost, perOccupied: labor.total.supplyPerOccupied },
  };
}

export type HotelReport = NonNullable<Awaited<ReturnType<typeof loadHotelReport>>>;

/** The report as rows of Section, Measure, Value (for a spreadsheet). */
export function reportRows(r: HotelReport): (string | number | null)[][] {
  const v = (x: number | null) => (x === null ? "" : x);
  return [
    ["Hotel", "Period", `${r.from} to ${r.to}`],
    ["Housekeeping", "Occupied room-nights", r.housekeeping.occupied],
    ["Housekeeping", "Rooms cleaned", r.housekeeping.cleans],
    ["Housekeeping", "Cleaning hours", r.housekeeping.hours],
    ["Housekeeping", "Minutes per occupied room", v(r.housekeeping.minutesPerOccupied)],
    ["Housekeeping", "Target minutes per occupied room", v(r.housekeeping.target)],
    ["Housekeeping", "Labor cost (USD)", r.housekeeping.laborCost],
    ["Housekeeping", "Labor cost per occupied room (USD)", v(r.housekeeping.costPerOccupied)],
    ["Quality", "Inspections", r.quality.inspections],
    ["Quality", "Pass rate (%)", v(r.quality.passRate)],
    ["Quality", "Average score", v(r.quality.avgScore)],
    ["Quality", "Re-cleans", r.quality.recleans],
    ["Maintenance", "Work orders opened", r.maintenance.opened],
    ["Maintenance", "Of which planned", r.maintenance.planned],
    ["Maintenance", "Work orders closed", r.maintenance.closed],
    ["Maintenance", "Average hours to close", v(r.maintenance.avgHoursToClose)],
    ["Maintenance", "Cost of closed work (USD)", r.maintenance.cost],
    ["Maintenance", "Of which parts and materials (USD)", r.maintenance.partsCost],
    ["Maintenance", "Open now", r.maintenance.openNow],
    ["Maintenance", "Rooms held now", r.maintenance.holdingRooms],
    ["Guest requests", "Requests", r.requests.count],
    ["Guest requests", "On time (%)", v(r.requests.onTimeRate)],
    ["Guest requests", "Average minutes to done", v(r.requests.avgMinutes)],
    ["Guest requests", "Open now (overdue)", `${r.requests.open} (${r.requests.overdue})`],
    ...r.requests.byType.map((t) => ["Guest requests by type", t.key, t.count] as (string | number)[]),
    ["Supplies", "Supply cost (USD)", r.supplies.cost],
    ["Supplies", "Supply cost per occupied room (USD)", v(r.supplies.perOccupied)],
    ...r.housekeeping.people.map((p) => ["Attendant productivity (%)", p.name, v(p.productivity)] as (string | number)[]),
  ];
}
