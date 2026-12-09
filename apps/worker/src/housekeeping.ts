/**
 * Hotel housekeeping tasks (5b). After each hotel booking sync (and on demand):
 *  1. record booking-system events (new, changed, cancelled, room moved) in pms_events,
 *     idempotent on a stable event id;
 *  2. plan today's and tomorrow's room tasks from the bookings and that hotel's rules,
 *     then apply them (create / re-time / cancel, never delete, never twice).
 * A dry run returns the plan and what would change, without applying it.
 */
import {
  DEFAULT_RULES, localDate, planHousekeeping,
  type HkEvent, type HkRule, type LaborStandard, type Logger, type PlannedTask, type Stay,
} from "@bg/core";
import type { Sql } from "./db";

interface ExistingRes { external_id: string; unit_id: string | null; status: string; check_out_time: string | null; check_in: string; check_out: string }

/** Compare incoming bookings with what we had, and record the changes as events. */
export async function recordPmsEvents(sql: Sql, connectionId: string, system: string, rows: Record<string, unknown>[], today: string) {
  const ids = rows.map((r) => r.external_id as string);
  if (ids.length === 0) return 0;
  const existing = await sql<ExistingRes>(
    `select external_id, unit_id, status, check_out_time::text, check_in::text, check_out::text from public.reservations where system = $1 and external_id = any($2::text[])`,
    [system, ids]);
  const before = new Map(existing.map((e) => [e.external_id, e]));
  let n = 0;
  for (const r of rows) {
    const ext = r.external_id as string;
    const prev = before.get(ext);
    const events: { id: string; type: string; payload: Record<string, unknown> }[] = [];
    if (!prev) events.push({ id: `${ext}:booked`, type: "booked", payload: { unit_id: r.unit_id, check_in: r.check_in, check_out: r.check_out } });
    else {
      if (prev.status !== "canceled" && r.status === "canceled") events.push({ id: `${ext}:canceled`, type: "canceled", payload: {} });
      if (prev.unit_id && r.unit_id && prev.unit_id !== r.unit_id) {
        events.push({ id: `${ext}:moved:${prev.unit_id}:${r.unit_id}`, type: "room_moved", payload: { from_unit: prev.unit_id, to_unit: r.unit_id, day: today } });
      }
      if ((prev.check_out_time ?? null)?.slice(0, 5) !== ((r.check_out_time as string | null) ?? null)?.slice(0, 5)) {
        events.push({ id: `${ext}:checkout_time:${r.check_out_time ?? "default"}`, type: "checkout_time_changed", payload: { from: prev.check_out_time, to: r.check_out_time } });
      }
      if (prev.check_in !== r.check_in || prev.check_out !== r.check_out) {
        events.push({ id: `${ext}:dates:${r.check_in}:${r.check_out}`, type: "dates_changed", payload: { check_in: r.check_in, check_out: r.check_out } });
      }
    }
    for (const e of events) {
      const res = await sql(
        `insert into public.pms_events (connection_id, system, property_id, event_id, event_type, payload, is_sample)
         values ($1, $2, $3, $4, $5, $6::jsonb, coalesce((select is_sample from public.properties where id = $3), false))
         on conflict (system, event_id) do nothing returning id`,
        [connectionId, system, r.property_id, `${system}:${e.id}`, e.type, JSON.stringify({ reservation: ext, ...e.payload })]);
      n += res.length;
    }
  }
  return n;
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Plan (and unless dryRun, apply) one hotel's room tasks for today and tomorrow. */
export async function planHotelTasks(sql: Sql, log: Logger, propertyId: string, opts: { dryRun?: boolean; now?: Date } = {}) {
  const [hotel] = await sql<{ id: string; timezone: string; default_checkin_time: string | null; default_checkout_time: string | null; business_unit: string; status: string }>(
    `select id, timezone, default_checkin_time::text, default_checkout_time::text, business_unit, status from public.properties where id = $1`, [propertyId]);
  if (!hotel || hotel.business_unit !== "hotel" || hotel.status !== "active") return { skipped: true };
  const today = localDate(opts.now ?? new Date(), hotel.timezone);
  const days = [today, addDays(today, 1)];
  const [hs] = await sql<{ tasks_enabled: boolean; stayover_every_days: number; shift_start: string; shift_end: string }>(
    `select tasks_enabled, stayover_every_days, shift_start::text, shift_end::text from public.hotel_settings where property_id = $1`, [propertyId]);
  if (!opts.dryRun && !hs?.tasks_enabled) return { skipped: true, reason: "Automatic room tasks are off for this hotel." };
  const ruleRows = await sql<{ event: HkEvent; enabled: boolean; priority: HkRule["priority"]; minutes_override: number | null; title: string | null }>(
    `select event, enabled, priority, minutes_override, title from public.hotel_task_rules where property_id = $1 and archived_at is null`, [propertyId]);
  const rules: Partial<Record<HkEvent, HkRule>> = {};
  for (const r of ruleRows) rules[r.event] = { enabled: r.enabled, priority: r.priority, minutesOverride: r.minutes_override, title: r.title };
  const rooms = await sql<{ id: string; name: string; room_type: string | null }>(
    `select id, name, room_type from public.units where property_id = $1 and archived_at is null and hk_status not in ('out_of_order', 'out_of_service')`, [propertyId]);
  const stays = await sql<{ external_id: string; unit_id: string | null; check_in: string; check_out: string; check_in_time: string | null; check_out_time: string | null; status: string }>(
    `select external_id, unit_id, check_in::text, check_out::text, check_in_time::text, check_out_time::text, status from public.reservations
     where property_id = $1 and archived_at is null and check_out >= $2::date and check_in <= $3::date`, [propertyId, days[0], days[1]]);
  const moveRows = await sql<{ payload: { reservation: string; from_unit: string; to_unit: string; day: string } }>(
    `select payload from public.pms_events where property_id = $1 and event_type = 'room_moved' and payload ->> 'day' = any($2::text[])`, [propertyId, days]);
  const standards = await sql<{ property_id: string | null; job_kind: string; room_type: string | null; clean_type: "departure" | "stayover" | null; minutes: number }>(
    `select property_id, job_kind, room_type, clean_type, minutes from public.labor_standards where archived_at is null and (property_id is null or property_id = $1)`, [propertyId]);

  const settings = {
    timezone: hotel.timezone, stayoverEveryDays: hs?.stayover_every_days ?? 1,
    shiftStart: (hs?.shift_start ?? "09:00").slice(0, 5), shiftEnd: (hs?.shift_end ?? "17:00").slice(0, 5),
    defaultCheckin: (hotel.default_checkin_time ?? "15:00").slice(0, 5), defaultCheckout: (hotel.default_checkout_time ?? "11:00").slice(0, 5),
  };
  const stayState: Stay[] = stays.map((r) => ({
    externalId: r.external_id, unitId: r.unit_id, checkIn: r.check_in, checkOut: r.check_out,
    checkInTime: r.check_in_time?.slice(0, 5) ?? null, checkOutTime: r.check_out_time?.slice(0, 5) ?? null,
    status: r.status === "canceled" || r.status === "cancelled" ? "canceled" : r.status,
  }));
  const moves = moveRows.map((m) => ({ reservation: m.payload.reservation, fromUnit: m.payload.from_unit, toUnit: m.payload.to_unit, day: m.payload.day }));
  const plan: PlannedTask[] = days.flatMap((day) => planHousekeeping({
    day, stays: stayState, moves, rooms: rooms.map((r) => ({ id: r.id, name: r.name, roomType: r.room_type })), settings, rules,
    standards: standards.map((s): LaborStandard => ({ propertyId: s.property_id, jobKind: s.job_kind, roomType: s.room_type, cleanType: s.clean_type, minutes: s.minutes })),
    propertyId,
  }));

  const desired = plan.map((t) => ({ key: t.key, type: t.type, unit_id: t.unitId, window_start: t.windowStart, window_end: t.windowEnd, minutes: t.minutes, rank: t.rank, title: t.title }));
  if (opts.dryRun) {
    const existing = await sql<{ task_key: string; status: string; window_start: string; estimated_minutes: number }>(
      `select task_key, status, window_start, estimated_minutes from public.jobs where property_id = $1 and task_key is not null and archived_at is null
         and task_type in ('departure', 'stayover', 'arrival', 'room_move') and (window_start at time zone $2)::date = any($3::date[])`,
      [propertyId, hotel.timezone, days]);
    const have = new Map(existing.map((e) => [e.task_key, e]));
    const wanted = new Set(desired.map((d) => d.key));
    return {
      days, plan,
      wouldCreate: desired.filter((d) => !have.has(d.key)).length,
      wouldChange: desired.filter((d) => { const e = have.get(d.key); return e && (e.status === "cancelled" || new Date(e.window_start).toISOString() !== d.window_start || e.estimated_minutes !== d.minutes); }).length,
      wouldCancel: existing.filter((e) => !wanted.has(e.task_key) && ["unassigned", "scheduled", "accepted"].includes(e.status)).length,
    };
  }
  // Rooms blocked in the booking system today: one work order each (rule "block"), never twice.
  let blocks = 0;
  if ((rules.block?.enabled ?? DEFAULT_RULES.block.enabled)) {
    const blocked = stays.filter((x) => x.status === "blocked" && x.unit_id && x.check_in <= days[0]! && x.check_out > days[0]!);
    for (const b of blocked) {
      const room = rooms.find((r) => r.id === b.unit_id);
      if (!room) continue;
      const [ref] = await sql<{ id: string }>(`select id from public.external_refs where system = 'pms_block' and entity_type = 'work_order' and external_id = $1`, [b.external_id]);
      if (ref) continue;
      const [item] = await sql<{ id: string }>(
        `insert into public.items (type, title, body, priority, property_id, unit_id, category_id, source, is_sample)
         values ('work_order', $1, $2, $3, $4, $5, (select id from public.work_categories where slug = 'maintenance' and archived_at is null), 'pms_block',
                 coalesce((select is_sample from public.properties where id = $4), false)) returning id`,
        [rules.block?.title ?? `Room ${room.name}: blocked in the booking system`, `Blocked ${b.check_in} to ${b.check_out}.`, rules.block?.priority ?? "normal", propertyId, room.id]);
      await sql(`insert into public.external_refs (system, entity_type, external_id, entity_id) values ('pms_block', 'work_order', $1, $2) on conflict do nothing`, [b.external_id, item!.id]);
      blocks++;
    }
  }

  const [applied] = await sql<{ r: { created: number; updated: number; cancelled: number } }>(
    `select app.apply_hk_tasks($1, $2::date[], $3::jsonb) as r`, [propertyId, days, JSON.stringify(desired)]);
  await sql(`update public.pms_events set processed_at = now() where property_id = $1 and processed_at is null`, [propertyId]);
  log.info({ propertyId, tasks: desired.length, blocks, ...applied?.r }, "housekeeping tasks applied");
  return { days, tasks: desired.length, workOrders: blocks, ...applied?.r };
}

export { DEFAULT_RULES };
