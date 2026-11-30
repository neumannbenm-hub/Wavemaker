/**
 * Hotel supervisor numbers, kept pure so they're tested:
 *  - dayPulse: where today stands (room statuses, arriving guests whose room isn't ready,
 *    each attendant's progress and whether they can finish in their shift);
 *  - laborKpis: cleaning minutes and cost per occupied room, and each attendant's
 *    time against the room-type standards.
 */
export interface PulseRoom { id: string; name: string; status: string; arrivalAt: Date | null }
export interface PulseTask {
  id: string; personId: string | null; personName: string | null; unitId: string | null; room: string;
  status: string; estimatedMinutes: number; workedMinutes: number; working: boolean;
}
export interface AttendantPulse {
  personId: string; name: string; assigned: number; done: number; inRoom: string | null;
  plannedMinutesLeft: number; workedMinutes: number; minutesLeftInShift: number; pace: "done" | "on_track" | "behind";
}
export interface Pulse {
  statusCounts: Record<string, number>;
  arrivalsNotReady: { unitId: string; room: string; arrivalAt: Date; minutesUntil: number }[];
  attendants: AttendantPulse[];
  unassigned: number;
}

const READY = new Set(["clean", "inspected"]);
const CLOSED = new Set(["completed", "cancelled"]);

export function dayPulse(input: { rooms: PulseRoom[]; tasks: PulseTask[]; now: Date; shiftEnd: Date }): Pulse {
  const statusCounts: Record<string, number> = {};
  for (const r of input.rooms) statusCounts[r.status] = (statusCounts[r.status] ?? 0) + 1;
  const arrivalsNotReady = input.rooms
    .filter((r) => r.arrivalAt && !READY.has(r.status))
    .map((r) => ({ unitId: r.id, room: r.name, arrivalAt: r.arrivalAt!, minutesUntil: Math.round((r.arrivalAt!.getTime() - input.now.getTime()) / 60_000) }))
    .sort((a, b) => a.arrivalAt.getTime() - b.arrivalAt.getTime() || a.room.localeCompare(b.room, undefined, { numeric: true }));
  const left = Math.max(0, Math.round((input.shiftEnd.getTime() - input.now.getTime()) / 60_000));
  const byPerson = new Map<string, PulseTask[]>();
  let unassigned = 0;
  for (const t of input.tasks) {
    if (t.status === "cancelled") continue;
    if (!t.personId) { if (!CLOSED.has(t.status)) unassigned += 1; continue; }
    byPerson.set(t.personId, [...(byPerson.get(t.personId) ?? []), t]);
  }
  const attendants = [...byPerson.entries()].map(([personId, tasks]): AttendantPulse => {
    const done = tasks.filter((t) => t.status === "completed").length;
    const open = tasks.filter((t) => !CLOSED.has(t.status));
    const plannedMinutesLeft = open.reduce((s, t) => s + Math.max(0, t.estimatedMinutes - t.workedMinutes), 0);
    const current = tasks.find((t) => t.working);
    return {
      personId, name: tasks[0]!.personName ?? "Unknown", assigned: tasks.length, done, inRoom: current?.room ?? null,
      plannedMinutesLeft, workedMinutes: tasks.reduce((s, t) => s + t.workedMinutes, 0), minutesLeftInShift: left,
      pace: open.length === 0 ? "done" : plannedMinutesLeft > left ? "behind" : "on_track",
    };
  }).sort((a, b) => (a.pace === "behind" ? 0 : 1) - (b.pace === "behind" ? 0 : 1) || a.name.localeCompare(b.name));
  return { statusCounts, arrivalsNotReady, attendants, unassigned };
}

export interface LaborClean { day: string; personId: string | null; personName: string | null; taskType: string; minutes: number; standardMinutes: number; cost: number | null }
export interface LaborDay { day: string; occupied: number; cleans: number; minutes: number; minutesPerOccupied: number | null; cost: number; costPerOccupied: number | null; supplyCost: number }
export interface LaborPerson { personId: string; name: string; rooms: number; minutes: number; standardMinutes: number; productivity: number | null }

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function laborKpis(input: { days: string[]; occupiedByDay: Record<string, number>; cleans: LaborClean[]; supplyCostByDay?: Record<string, number> }) {
  const days: LaborDay[] = input.days.map((day) => {
    const c = input.cleans.filter((x) => x.day === day);
    const occupied = input.occupiedByDay[day] ?? 0;
    const minutes = c.reduce((s, x) => s + x.minutes, 0);
    const cost = r2(c.reduce((s, x) => s + (x.cost ?? 0), 0));
    return {
      day, occupied, cleans: c.length, minutes,
      minutesPerOccupied: occupied ? r1(minutes / occupied) : null,
      cost, costPerOccupied: occupied ? r2(cost / occupied) : null,
      supplyCost: r2(input.supplyCostByDay?.[day] ?? 0),
    };
  });
  const people = new Map<string, LaborPerson>();
  for (const x of input.cleans) {
    if (!x.personId) continue;
    const p = people.get(x.personId) ?? { personId: x.personId, name: x.personName ?? "Unknown", rooms: 0, minutes: 0, standardMinutes: 0, productivity: null };
    p.rooms += 1; p.minutes += x.minutes; p.standardMinutes += x.standardMinutes;
    people.set(x.personId, p);
  }
  // Productivity: the standard time for the rooms they did, as a share of the time they took (100% = on standard).
  const byPerson = [...people.values()].map((p) => ({ ...p, productivity: p.minutes ? Math.round((p.standardMinutes / p.minutes) * 100) : null }))
    .sort((a, b) => (a.productivity ?? 999) - (b.productivity ?? 999) || a.name.localeCompare(b.name));
  const occupied = days.reduce((s, d) => s + d.occupied, 0);
  const minutes = days.reduce((s, d) => s + d.minutes, 0);
  const cost = r2(days.reduce((s, d) => s + d.cost, 0));
  const supplyCost = r2(days.reduce((s, d) => s + d.supplyCost, 0));
  return {
    days, byPerson,
    total: { occupied, cleans: days.reduce((s, d) => s + d.cleans, 0), minutes, minutesPerOccupied: occupied ? r1(minutes / occupied) : null, cost,
      costPerOccupied: occupied ? r2(cost / occupied) : null, supplyCost, supplyPerOccupied: occupied ? r2(supplyCost / occupied) : null },
  };
}
