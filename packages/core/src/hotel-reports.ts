/**
 * Guest request timing and go-live readiness, kept pure so they're tested.
 */
export interface RequestRow { status: string; routesTo: string; createdAt: Date; dueAt: Date; doneAt: Date | null; typeName: string }
export interface RequestStats { count: number; done: number; open: number; overdue: number; onTimeRate: number | null; avgMinutes: number | null }

/** On time = done by its due time. Open ones past due count as overdue (and not on time). */
export function requestStats(rows: RequestRow[], now: Date): RequestStats {
  const live = rows.filter((r) => r.status !== "cancelled");
  const done = live.filter((r) => r.status === "done" && r.doneAt);
  const open = live.filter((r) => r.status === "open" || r.status === "in_progress");
  const overdue = open.filter((r) => r.dueAt < now).length;
  const onTime = done.filter((r) => r.doneAt! <= r.dueAt).length;
  const judged = done.length + overdue;
  const minutes = done.map((r) => (r.doneAt!.getTime() - r.createdAt.getTime()) / 60_000);
  return {
    count: live.length, done: done.length, open: open.length, overdue,
    onTimeRate: judged ? Math.round((onTime / judged) * 1000) / 10 : null,
    avgMinutes: minutes.length ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length) : null,
  };
}

/** Requests grouped by a key (type or route), busiest first. */
export function requestsBy(rows: RequestRow[], key: "typeName" | "routesTo", now: Date) {
  const groups = new Map<string, RequestRow[]>();
  for (const r of rows) groups.set(r[key], [...(groups.get(r[key]) ?? []), r]);
  return [...groups.entries()].map(([k, g]) => ({ key: k, ...requestStats(g, now) })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export type ReadinessKind = "auto" | "manual";
export interface ReadinessStep { key: string; label: string; kind: ReadinessKind; done: boolean; detail: string; required: boolean }

/** Facts the go-live page checks automatically. */
export interface HotelFacts {
  rooms: number; roomsWithType: number; roomsWithZone: number; roomTypes: string[]; roomTypesWithStandards: string[];
  hotelChecklists: number; attendants: number; attendantsWithLogin: number; supervisors: number;
  suppliesWithUsage: number; assets: number; pmsMode: string | null; writesEnabled: boolean; sampleRooms: number;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function readiness(f: HotelFacts, manual: Record<string, boolean>): { steps: ReadinessStep[]; ready: boolean; done: number; total: number } {
  const missingStd = f.roomTypes.filter((t) => !f.roomTypesWithStandards.includes(t));
  const auto: ReadinessStep[] = [
    { key: "rooms", label: "Rooms set up with type and floor", kind: "auto", required: true,
      done: f.rooms > 0 && f.roomsWithType === f.rooms && f.roomsWithZone === f.rooms,
      detail: f.rooms === 0 ? "No rooms yet." : `${plural(f.rooms, "room")}; ${f.rooms - f.roomsWithType} without a type, ${f.rooms - f.roomsWithZone} without a floor.` },
    { key: "standards", label: "Cleaning time standard for every room type", kind: "auto", required: true,
      done: f.roomTypes.length > 0 && missingStd.length === 0, detail: missingStd.length ? `Missing: ${missingStd.join(", ")}.` : "All room types have one." },
    { key: "checklists", label: "The hotel's own room checklists", kind: "auto", required: false,
      done: f.hotelChecklists > 0, detail: f.hotelChecklists ? plural(f.hotelChecklists, "checklist") : "Using the general checklists (fine to start with)." },
    { key: "staff", label: "Room attendants have their own login", kind: "auto", required: true,
      done: f.attendants > 0 && f.attendantsWithLogin === f.attendants, detail: `${f.attendantsWithLogin} of ${plural(f.attendants, "attendant")} have one.` },
    { key: "supervisors", label: "At least one supervisor (GM or housekeeping lead)", kind: "auto", required: true,
      done: f.supervisors > 0, detail: plural(f.supervisors, "supervisor") },
    { key: "supplies", label: "Supplies list with what each clean uses", kind: "auto", required: false,
      done: f.suppliesWithUsage > 0, detail: plural(f.suppliesWithUsage, "item") + " count down with each clean." },
    { key: "equipment", label: "Equipment list", kind: "auto", required: false, done: f.assets > 0, detail: plural(f.assets, "piece") },
    { key: "booking_system", label: "Booking system connected (live, read-only first)", kind: "auto", required: true,
      done: f.pmsMode !== null && f.pmsMode !== "stub", detail: f.pmsMode === null ? "Not set up." : f.pmsMode === "stub" ? "Still on sample data (stub)." : `Mode: ${f.pmsMode}.` },
    { key: "writes_off", label: "Writing back to the booking system is off for the first week", kind: "auto", required: false,
      done: !f.writesEnabled, detail: f.writesEnabled ? "The write switch is on." : "Off." },
    { key: "no_sample", label: "No sample rooms left", kind: "auto", required: true, done: f.sampleRooms === 0, detail: f.sampleRooms ? `${plural(f.sampleRooms, "sample room")} still there.` : "None." },
  ];
  const manualSteps: ReadinessStep[] = [
    { key: "staff_trained", label: "Attendants shown the staff app on their own phones", kind: "manual", required: true, done: false, detail: "" },
    { key: "inspection_reviewed", label: "Inspection pass mark and spot-check share reviewed", kind: "manual", required: false, done: false, detail: "" },
    { key: "spanish_checked", label: "Spanish wording checked by a Spanish-speaking supervisor", kind: "manual", required: false, done: false, detail: "" },
    { key: "trial_day", label: "One trial day run alongside the current process", kind: "manual", required: true, done: false, detail: "" },
    { key: "fallback", label: "Paper fallback agreed (if phones or Wi-Fi fail)", kind: "manual", required: true, done: false, detail: "" },
  ].map((s) => ({ ...s, kind: "manual" as const, done: Boolean(manual[s.key]) }));
  const steps = [...auto, ...manualSteps];
  return { steps, ready: steps.every((s) => s.done || !s.required), done: steps.filter((s) => s.done).length, total: steps.length };
}

export const ROLLOUT_MANUAL_KEYS = ["staff_trained", "inspection_reviewed", "spanish_checked", "trial_day", "fallback"] as const;
