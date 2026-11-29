"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertNoAccessCodes } from "@bg/core";
import type { FormState } from "@/components/action-form";
import { requireAccess } from "@/lib/access";
import { requestDecision } from "@/lib/server/decisions";
import { STATUS_LABEL } from "@/lib/server/hotel-board";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const g = (f: FormData, k: string) => (f.get(k) ?? "") as string;
const done = (hotel: string, unit?: string) => { revalidatePath(`/hotels/${hotel}`); if (unit) revalidatePath(`/hotels/${hotel}/rooms/${unit}`); };

/** Change a room's housekeeping status. With the PMS write switch on, a supervisor's change also asks (in context) to send it to the booking system. */
export async function setRoomStatus(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({
    unit_id: z.uuid(), property_id: z.uuid(),
    status: z.enum(["dirty", "in_progress", "clean", "inspected", "out_of_order", "out_of_service"]),
    note: z.string().max(500),
  }).safeParse({ unit_id: g(f, "unit_id"), property_id: g(f, "property_id"), status: g(f, "status"), note: g(f, "note") });
  if (!p.success) return { status: "error", message: "Unknown room or status." };
  try { assertNoAccessCodes(p.data.note); } catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Remove the code." }; }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("set_room_status", { p_unit: p.data.unit_id, p_status: p.data.status, p_note: p.data.note });
  if (error) return { status: "error", message: error.message };
  const res = data as { writeback?: boolean } | null;
  if (res?.writeback) {
    const { data: u } = await supabase.from("units").select("name, pms_unit_id").eq("id", p.data.unit_id).single();
    await requestDecision(supabase, {
      kind: "pms_room_status",
      title: `Send room ${u?.name} as "${STATUS_LABEL[p.data.status]}" to the booking system?`,
      context: `The room board now shows room ${u?.name} as ${STATUS_LABEL[p.data.status]}. Write-back is switched on for this hotel's booking system, so each update needs your OK.`,
      recommendation: "Approve if the booking system should show the same status (e.g. so the front desk can assign the room).",
      options: [{ id: "approve", label: "Send to booking system", type: "approve" }, { id: "skip", label: "Don't send", type: "reject" }],
      homeEntityType: "hotel_board", homeEntityId: p.data.property_id, propertyId: p.data.property_id, urgency: "normal",
      dueAt: new Date(Date.now() + 2 * 3600_000), dedupeKey: `pms_room_status:${p.data.unit_id}:${p.data.status}`,
      linked: [{ type: "unit", id: p.data.unit_id, label: `Room ${u?.name}` }],
    }).catch(() => null);
  }
  done(p.data.property_id, p.data.unit_id);
  return { status: "ok", message: `Room is now ${STATUS_LABEL[p.data.status]?.toLowerCase()}.` };
}

export async function toggleDnd(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({ unit_id: z.uuid(), property_id: z.uuid(), dnd: z.enum(["on", "off"]) })
    .safeParse({ unit_id: g(f, "unit_id"), property_id: g(f, "property_id"), dnd: g(f, "dnd") });
  if (!p.success) return { status: "error", message: "Unknown room." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_room_dnd", { p_unit: p.data.unit_id, p_dnd: p.data.dnd === "on" });
  if (error) return { status: "error", message: error.message };
  done(p.data.property_id, p.data.unit_id);
  return { status: "ok", message: p.data.dnd === "on" ? "Do not disturb is on." : "Do not disturb cleared." };
}

// ----------------------------------------------------------------- setup (Owner / GM)
export async function saveZone(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({ property_id: z.uuid(), name: z.string().trim().min(1).max(60), kind: z.enum(["floor", "zone"]), sort: z.coerce.number().int().min(0).max(1000) })
    .safeParse({ property_id: g(f, "property_id"), name: g(f, "name"), kind: g(f, "kind") || "floor", sort: g(f, "sort") || "100" });
  if (!p.success) return { status: "error", message: "Give the floor or zone a name." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("hotel_zones").insert(p.data);
  if (error) return { status: "error", message: error.code === "23505" ? "That name is already used." : "Only the Owner or this hotel's GM can change the setup." };
  revalidatePath(`/hotels/${p.data.property_id}/setup`);
  return { status: "ok", message: "Added." };
}

export async function saveRoom(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({
    id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
    property_id: z.uuid(), name: z.string().trim().min(1).max(20),
    room_type: z.string().trim().max(60).transform((v) => v || null),
    zone_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
    pms_unit_id: z.string().trim().max(100).transform((v) => v || null),
    sort: z.coerce.number().int().min(0).max(100000),
  }).safeParse({ id: g(f, "id"), property_id: g(f, "property_id"), name: g(f, "name"), room_type: g(f, "room_type"), zone_id: g(f, "zone_id"),
    pms_unit_id: g(f, "pms_unit_id"), sort: g(f, "sort") || "100" });
  if (!p.success) return { status: "error", message: "Check the room number." };
  const supabase = await createSupabaseServerClient();
  const { id, ...row } = p.data;
  const { error } = id ? await supabase.from("units").update(row).eq("id", id) : await supabase.from("units").insert(row);
  if (error) return { status: "error", message: error.code === "23505" ? "That room number already exists." : "Only the Owner or this hotel's GM can change the setup." };
  revalidatePath(`/hotels/${p.data.property_id}/setup`);
  revalidatePath(`/hotels/${p.data.property_id}`);
  return { status: "ok", message: id ? "Saved." : "Room added." };
}
