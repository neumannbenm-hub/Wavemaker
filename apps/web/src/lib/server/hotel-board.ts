import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { localDate } from "@bg/core";
import type { Database } from "@bg/db";

type Db = SupabaseClient<Database>;

export type Occupancy = "vacant" | "due_in" | "due_out" | "stayover" | "turn"; // turn = departure and arrival today
export interface BoardRoom {
  id: string; name: string; roomType: string | null; zoneId: string | null; zoneName: string; sort: number;
  status: string; dnd: boolean; oooReason: string | null; pmsStatus: string | null; statusAt: string | null;
  occupancy: Occupancy; arrival: string | null; departure: string | null; guests: number | null;
  attendant: string | null; workOrders: number; priority: boolean;
}

export const HK_STATUSES = ["dirty", "in_progress", "clean", "inspected", "out_of_order", "out_of_service"] as const;
export const STATUS_LABEL: Record<string, string> = {
  dirty: "Dirty", in_progress: "In progress", clean: "Clean", inspected: "Inspected", out_of_order: "Out of order", out_of_service: "Out of service",
};
export const OCC_LABEL: Record<Occupancy, string> = { vacant: "Vacant", due_in: "Arriving", due_out: "Due out", stayover: "Stayover", turn: "Out & in" };
const READY = new Set(["clean", "inspected"]);

/** Everything the room board shows for one hotel, for "today" in the hotel's time zone. */
export async function loadBoard(supabase: Db, propertyId: string) {
  const { data: hotel } = await supabase.from("properties").select("id, name, timezone, business_unit, pms_system, default_checkin_time, default_checkout_time").eq("id", propertyId).maybeSingle();
  if (!hotel) return null;
  const today = localDate(new Date(), hotel.timezone);
  const [{ data: units }, { data: zones }, { data: stays }, { data: jobs }, { data: wos }] = await Promise.all([
    supabase.from("units").select("id, name, room_type, zone_id, sort, hk_status, dnd, out_of_order_reason, pms_room_status, hk_status_at")
      .eq("property_id", propertyId).is("archived_at", null).order("sort").order("name"),
    supabase.from("hotel_zones").select("id, name, kind, sort").eq("property_id", propertyId).is("archived_at", null).order("sort"),
    supabase.from("reservations").select("unit_id, check_in, check_out, check_in_time, check_out_time, guest_count, status")
      .eq("property_id", propertyId).is("archived_at", null).lte("check_in", today).gte("check_out", today).neq("status", "canceled").neq("status", "cancelled"),
    supabase.from("jobs").select("unit_id, assignee_person_id, people:assignee_person_id(full_name)").eq("property_id", propertyId).eq("kind", "hk_room")
      .is("archived_at", null).neq("status", "cancelled").gte("window_start", `${today}T00:00:00Z`).lt("window_start", `${today}T23:59:59Z`),
    supabase.from("items").select("unit_id").eq("property_id", propertyId).eq("type", "work_order").in("status", ["open", "in_progress", "waiting"]).is("archived_at", null),
  ]);
  const zoneName = new Map((zones ?? []).map((z) => [z.id, z.name]));
  const rooms: BoardRoom[] = (units ?? []).map((u) => {
    const mine = (stays ?? []).filter((s) => s.unit_id === u.id);
    const arriving = mine.find((s) => s.check_in === today);
    const leaving = mine.find((s) => s.check_out === today);
    const staying = mine.find((s) => s.check_in < today && s.check_out > today);
    const occupancy: Occupancy = arriving && leaving ? "turn" : arriving ? "due_in" : leaving ? "due_out" : staying ? "stayover" : "vacant";
    const job = (jobs ?? []).find((j) => j.unit_id === u.id);
    const person = job ? (Array.isArray(job.people) ? job.people[0] : job.people) : null;
    const arrival = arriving ? (arriving.check_in_time ?? hotel.default_checkin_time)?.slice(0, 5) ?? null : null;
    return {
      id: u.id, name: u.name, roomType: u.room_type, zoneId: u.zone_id, zoneName: u.zone_id ? zoneName.get(u.zone_id) ?? "Other" : "Unassigned", sort: u.sort,
      status: u.hk_status, dnd: u.dnd, oooReason: u.out_of_order_reason, pmsStatus: u.pms_room_status, statusAt: u.hk_status_at,
      occupancy, arrival, departure: leaving ? (leaving.check_out_time ?? hotel.default_checkout_time)?.slice(0, 5) ?? null : null,
      guests: (arriving ?? staying ?? leaving)?.guest_count ?? null,
      attendant: person?.full_name ?? null, workOrders: (wos ?? []).filter((w) => w.unit_id === u.id).length,
      priority: Boolean(arriving) && !READY.has(u.hk_status),
    };
  });
  return { hotel, today, rooms, zones: zones ?? [] };
}
