import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dayPulse, dayRange, findStandard, jobPay, laborKpis, localDate, zonedTimeToUtc, type LaborClean, type LaborStandard, type PulseTask } from "@bg/core";
import type { Database } from "@bg/db";
import { loadRates, workedMinutesByJob } from "./workforce";

type Db = SupabaseClient<Database>;
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const OPEN = ["open", "in_progress", "waiting"];

/** Everything the supervisor's Today page shows for one hotel, as of `now`. */
export async function loadToday(supabase: Db, propertyId: string, now: Date) {
  const { data: hotel } = await supabase.from("properties").select("id, name, timezone, default_checkin_time").eq("id", propertyId).maybeSingle();
  if (!hotel) return null;
  const tz = hotel.timezone ?? "America/New_York";
  const today = localDate(now, tz);
  const dayStart = zonedTimeToUtc(today, "00:00", tz);
  const dayEnd = new Date(dayStart.getTime() + 86400_000);
  const [{ data: hs }, { data: rooms }, { data: arrivals }, { data: tasks }, { data: inspections }, { data: holding }, { data: low }] = await Promise.all([
    supabase.from("hotel_settings").select("shift_start, shift_end").eq("property_id", propertyId).maybeSingle(),
    supabase.from("units").select("id, name, hk_status, floor").eq("property_id", propertyId).is("archived_at", null),
    supabase.from("reservations").select("unit_id, check_in_time").eq("property_id", propertyId).eq("check_in", today).in("status", ["booked", "tentative"]).is("archived_at", null),
    supabase.from("jobs").select("id, unit_id, status, task_type, estimated_minutes, assignee_person_id, units(name), people!jobs_assignee_person_id_fkey(full_name)")
      .eq("property_id", propertyId).eq("kind", "hk_room").is("archived_at", null).gte("window_start", dayStart.toISOString()).lt("window_start", dayEnd.toISOString()),
    supabase.from("jobs").select("id, status").eq("property_id", propertyId).eq("task_type", "inspection").in("status", ["unassigned", "scheduled", "accepted", "in_progress"]).is("archived_at", null),
    supabase.from("items").select("id, title, unit_id").eq("property_id", propertyId).eq("type", "work_order").eq("blocks_room", true).in("status", OPEN).is("archived_at", null),
    supabase.from("supply_items").select("id, name, on_hand, reorder_at, unit").eq("property_id", propertyId).is("archived_at", null),
  ]);
  const { data: asks } = await supabase.from("guest_requests").select("due_at").eq("property_id", propertyId).in("status", ["open", "in_progress"]).is("archived_at", null);
  const ids = (tasks ?? []).map((t) => t.id);
  const [worked, { data: open }] = await Promise.all([
    workedMinutesByJob(supabase, ids),
    ids.length ? supabase.from("time_entries").select("job_id, started_at").in("job_id", ids).is("ended_at", null).is("archived_at", null) : Promise.resolve({ data: [] }),
  ]);
  const working = new Map((open ?? []).map((o) => [o.job_id, o.started_at]));
  const roomName = new Map((rooms ?? []).map((r) => [r.id, r.name]));
  const checkin = (hotel.default_checkin_time ?? "15:00").slice(0, 5);
  const arrivalAt = new Map<string, Date>();
  for (const a of arrivals ?? []) {
    if (!a.unit_id) continue;
    const at = zonedTimeToUtc(today, (a.check_in_time ?? checkin).slice(0, 5), tz);
    const prev = arrivalAt.get(a.unit_id);
    if (!prev || at < prev) arrivalAt.set(a.unit_id, at);
  }
  const pulseTasks: PulseTask[] = (tasks ?? []).map((t) => {
    const startedOpen = working.get(t.id);
    const live = startedOpen ? Math.max(0, (now.getTime() - new Date(startedOpen).getTime()) / 60_000) : 0;
    return {
      id: t.id, personId: t.assignee_person_id, personName: one(t.people as { full_name: string } | null)?.full_name ?? null, unitId: t.unit_id,
      room: one(t.units as { name: string } | null)?.name ?? roomName.get(t.unit_id ?? "") ?? "", status: t.status,
      estimatedMinutes: t.estimated_minutes, workedMinutes: Math.round((worked.get(t.id) ?? 0) + live), working: Boolean(startedOpen),
    };
  });
  const shiftEnd = zonedTimeToUtc(today, (hs?.shift_end ?? "17:00").slice(0, 5), tz);
  const pulse = dayPulse({
    rooms: (rooms ?? []).map((r) => ({ id: r.id, name: r.name, status: r.hk_status, arrivalAt: arrivalAt.get(r.id) ?? null })),
    tasks: pulseTasks, now, shiftEnd,
  });
  return {
    hotel, today, tz, shiftEnd, pulse,
    tasksDone: pulseTasks.filter((t) => t.status === "completed").length,
    tasksTotal: pulseTasks.filter((t) => t.status !== "cancelled").length,
    recleansOpen: (tasks ?? []).filter((t) => t.task_type === "reclean" && !["completed", "cancelled"].includes(t.status)).length,
    inspectionsWaiting: (inspections ?? []).length,
    roomsHeld: (holding ?? []).map((h) => ({ id: h.id, title: h.title, room: roomName.get(h.unit_id ?? "") ?? "" })),
    requestsOpen: (asks ?? []).length,
    requestsOverdue: (asks ?? []).filter((a) => new Date(a.due_at) < now).length,
    lowStock: (low ?? []).filter((s) => s.on_hand <= s.reorder_at).map((s) => ({ id: s.id, name: s.name, onHand: s.on_hand, unit: s.unit })),
  };
}

/** Labor and supply cost per occupied room, and each attendant against the standards, for the `days` hotel days ending today. */
export async function loadLabor(supabase: Db, propertyId: string, days: number, now: Date) {
  const { data: hotel } = await supabase.from("properties").select("id, name, timezone").eq("id", propertyId).maybeSingle();
  if (!hotel) return null;
  const tz = hotel.timezone ?? "America/New_York";
  // The hotel's own calendar day, not UTC (in the evening UTC is already tomorrow).
  const today = localDate(now, tz);
  const from = new Date(Date.parse(`${today}T12:00:00Z`) - (days - 1) * 86400_000).toISOString().slice(0, 10);
  const range = dayRange(from, days);
  const to = range.at(-1)!;
  const start = zonedTimeToUtc(from, "00:00", tz);
  const end = new Date(zonedTimeToUtc(to, "00:00", tz).getTime() + 86400_000);
  const [{ data: stays }, { data: jobs }, { data: stds }, { data: usage }, { data: hs }, rates] = await Promise.all([
    supabase.from("reservations").select("unit_id, check_in, check_out").eq("property_id", propertyId).in("status", ["booked", "tentative"]).is("archived_at", null)
      .lte("check_in", to).gt("check_out", from).limit(5000),
    supabase.from("jobs").select("id, title, kind, task_type, category_id, property_id, assignee_person_id, estimated_minutes, checked_in_at, checked_out_at, window_start, pay_amount, units(room_type), people!jobs_assignee_person_id_fkey(full_name)")
      .eq("property_id", propertyId).eq("kind", "hk_room").eq("status", "completed").is("archived_at", null)
      .gte("checked_out_at", start.toISOString()).lt("checked_out_at", end.toISOString()).limit(5000),
    supabase.from("labor_standards").select("property_id, job_kind, room_type, clean_type, minutes").is("archived_at", null),
    supabase.from("supply_usage").select("used_on, cost").eq("property_id", propertyId).gte("used_on", from).lte("used_on", to).is("archived_at", null).limit(20000),
    supabase.from("hotel_settings").select("target_minutes_per_occupied_room").eq("property_id", propertyId).maybeSingle(),
    loadRates(supabase),
  ]);
  const occupiedByDay: Record<string, number> = {};
  for (const d of range) occupiedByDay[d] = (stays ?? []).filter((s) => s.check_in <= d && s.check_out > d).length;
  const standards: LaborStandard[] = (stds ?? []).map((s) => ({ propertyId: s.property_id, jobKind: s.job_kind, roomType: s.room_type, cleanType: s.clean_type as LaborStandard["cleanType"], minutes: s.minutes }));
  const worked = await workedMinutesByJob(supabase, (jobs ?? []).map((j) => j.id));
  const cleans: LaborClean[] = (jobs ?? []).map((j) => {
    const roomType = one(j.units as { room_type: string | null } | null)?.room_type ?? null;
    const cleanType = j.task_type === "stayover" ? "stayover" as const : "departure" as const;
    const day = localDate(new Date(j.checked_out_at ?? j.window_start), tz);
    const pay = jobPay({
      id: j.id, title: j.title, personId: j.assignee_person_id, propertyId: j.property_id, kind: j.kind, categoryId: j.category_id, day,
      estimatedMinutes: j.estimated_minutes, checkedInAt: j.checked_in_at ? new Date(j.checked_in_at) : null, checkedOutAt: j.checked_out_at ? new Date(j.checked_out_at) : null,
      payAmount: j.pay_amount === null ? null : Number(j.pay_amount), workedMinutes: worked.get(j.id) ?? null,
    }, rates);
    // Re-cleans redo someone's work: no standard time, so they count against productivity.
    const standard = j.task_type === "reclean" ? 0 : findStandard(standards, { propertyId, jobKind: "hk_room", roomType, cleanType })?.minutes ?? j.estimated_minutes;
    return { day, personId: j.assignee_person_id, personName: one(j.people as { full_name: string } | null)?.full_name ?? null, taskType: j.task_type ?? "", minutes: pay.minutes, standardMinutes: standard, cost: pay.amount };
  });
  const supplyCostByDay: Record<string, number> = {};
  for (const u of usage ?? []) supplyCostByDay[u.used_on] = (supplyCostByDay[u.used_on] ?? 0) + Number(u.cost ?? 0);
  return { hotel, range, target: hs?.target_minutes_per_occupied_room === null || hs?.target_minutes_per_occupied_room === undefined ? null : Number(hs.target_minutes_per_occupied_room),
    unpriced: cleans.filter((c) => c.cost === null).length, ...laborKpis({ days: range, occupiedByDay, cleans, supplyCostByDay }) };
}
