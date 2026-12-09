"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertNoAccessCodes, ROLLOUT_MANUAL_KEYS } from "@bg/core";
import type { FormState } from "@/components/action-form";
import { requireAccess, requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const g = (f: FormData, k: string) => (f.get(k) ?? "") as string;
const refresh = (p: string) => { revalidatePath(`/hotels/${p}/requests`); revalidatePath(`/hotels/${p}/today`); revalidatePath("/field/rooms"); };

/** Log a guest request on a room (anyone working at the hotel). The database routes it. */
export async function logGuestRequest(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({
    property_id: z.uuid(), unit_id: z.uuid(), type_id: z.uuid(),
    details: z.string().trim().max(1000), source: z.enum(["phone", "front_desk", "in_person", "staff", "message"]),
    urgent: z.string().optional().transform((v) => v === "on"),
  }).safeParse({ property_id: g(f, "property_id"), unit_id: g(f, "unit_id"), type_id: g(f, "type_id"), details: g(f, "details"), source: g(f, "source") || "front_desk", urgent: f.get("urgent") ?? undefined });
  if (!p.success) return { status: "error", message: "Pick the room and what they asked for." };
  // Guest words are stored as data only; door and lock codes never go in them.
  try { assertNoAccessCodes({ details: p.data.details }); } catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Remove the code." }; }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("log_guest_request", { p_unit: p.data.unit_id, p_type: p.data.type_id, p_details: p.data.details, p_source: p.data.source, p_urgent: p.data.urgent });
  if (error) return { status: "error", message: ["42501", "22023", "P0002", "P0003"].includes(error.code ?? "") ? error.message : "Could not log the request." };
  refresh(p.data.property_id);
  return { status: "ok", message: "Logged and sent to the right person." };
}

/** Start, finish or cancel a request. */
export async function setGuestRequestStatus(f: FormData) {
  await requireAccess();
  const p = z.object({ id: z.uuid(), property_id: z.uuid(), status: z.enum(["in_progress", "done", "cancelled", "open"]) })
    .safeParse({ id: g(f, "id"), property_id: g(f, "property_id"), status: g(f, "status") });
  if (!p.success) return;
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("set_guest_request_status", { p_request: p.data.id, p_status: p.data.status });
  refresh(p.data.property_id);
}

/** Add or edit one of this hotel's request types (name in English and Spanish, who handles it, how soon). */
export async function saveRequestType(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = z.object({
    id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null), property_id: z.uuid(),
    name: z.string().trim().min(1).max(80), name_es: z.string().trim().max(80),
    routes_to: z.enum(["housekeeping", "maintenance", "front_desk"]), due_minutes: z.coerce.number().int().min(1).max(1440),
    active: z.string().optional().transform((v) => v === "on"),
  }).safeParse({ id: g(f, "id"), property_id: g(f, "property_id"), name: g(f, "name"), name_es: g(f, "name_es"), routes_to: g(f, "routes_to"),
    due_minutes: g(f, "due_minutes"), active: f.get("active") ?? (g(f, "id") ? undefined : "on") });
  if (!p.success) return { status: "error", message: "Give it a name and a time between 1 and 1440 minutes." };
  const supabase = await createSupabaseServerClient();
  const row = { name: p.data.name, name_i18n: p.data.name_es ? { es: p.data.name_es } : {}, routes_to: p.data.routes_to, due_minutes: p.data.due_minutes, active: p.data.active };
  const res = p.data.id
    ? await supabase.from("guest_request_types").update(row).eq("id", p.data.id).eq("property_id", p.data.property_id).select("id")
    : await supabase.from("guest_request_types").insert({ ...row, property_id: p.data.property_id }).select("id");
  if (res.error || !res.data?.length) return { status: "error", message: "Only this hotel's managers can change request types." };
  revalidatePath(`/hotels/${p.data.property_id}/requests`);
  return { status: "ok", message: p.data.id ? "Saved." : "Added." };
}

/** Make this hotel's own copy of the general request types, to edit (the hotel then uses only its own list). */
export async function copyRequestTypes(f: FormData) {
  await requireManager();
  const prop = z.uuid().safeParse(g(f, "property_id"));
  if (!prop.success) return;
  const supabase = await createSupabaseServerClient();
  const { data: general } = await supabase.from("guest_request_types").select("name, name_i18n, routes_to, due_minutes, sort").is("property_id", null).is("archived_at", null).eq("active", true);
  if (general?.length) await supabase.from("guest_request_types").insert(general.map((t) => ({ ...t, property_id: prop.data })));
  revalidatePath(`/hotels/${prop.data}/requests`);
}

/** Tick (or untick) a go-live step that a person confirms. */
export async function setRolloutStep(f: FormData) {
  const access = await requireManager();
  const p = z.object({ property_id: z.uuid(), step_key: z.enum(ROLLOUT_MANUAL_KEYS), done: z.enum(["1", "0"]) })
    .safeParse({ property_id: g(f, "property_id"), step_key: g(f, "step_key"), done: g(f, "done") });
  if (!p.success) return;
  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase.from("rollout_steps").select("id").eq("property_id", p.data.property_id).eq("step_key", p.data.step_key).is("archived_at", null).maybeSingle();
  const patch = p.data.done === "1" ? { done_at: new Date().toISOString(), done_by: access.person_id } : { done_at: null, done_by: null };
  if (row) await supabase.from("rollout_steps").update(patch).eq("id", row.id);
  else await supabase.from("rollout_steps").insert({ property_id: p.data.property_id, step_key: p.data.step_key, ...patch });
  revalidatePath(`/hotels/${p.data.property_id}/rollout`);
}

/** The day the hotel starts using the app for real. */
export async function setGoLiveDate(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = z.object({ property_id: z.uuid(), go_live_on: z.union([z.iso.date(), z.literal("")]).transform((v) => v || null) })
    .safeParse({ property_id: g(f, "property_id"), go_live_on: g(f, "go_live_on") });
  if (!p.success) return { status: "error", message: "Pick a date." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("hotel_settings").upsert({ property_id: p.data.property_id, go_live_on: p.data.go_live_on }, { onConflict: "property_id" });
  if (error) return { status: "error", message: "Only the Owner or this hotel's GM can set the date." };
  revalidatePath(`/hotels/${p.data.property_id}/rollout`);
  return { status: "ok", message: "Saved." };
}
