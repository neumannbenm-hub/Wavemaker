"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertNoAccessCodes } from "@bg/core";
import type { FormState } from "@/components/action-form";
import { requireAccess, type Access } from "@/lib/access";
import { availableMinutesOn, localDate, overloaded } from "@bg/core";
import { requestDecision } from "@/lib/server/decisions";
import { getQueue, isQueueConfigured, QUEUES } from "@/lib/server/queue";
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

// ----------------------------------------------------------------- 5b: settings, rules, standards
const HHMM = z.string().regex(/^\d{2}:\d{2}$/);
export async function saveHotelSettings(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({
    property_id: z.uuid(),
    tasks_enabled: z.string().optional().transform((v) => v === "on"),
    stayover_every_days: z.coerce.number().int().min(0).max(14),
    stayover_skip_dnd: z.string().optional().transform((v) => v === "on"),
    measure: z.enum(["minutes", "credits"]),
    shift_start: HHMM, shift_end: HHMM,
    languages: z.string().max(100),
    overload_tolerance_minutes: z.coerce.number().int().min(0).max(600),
  }).safeParse({ property_id: g(f, "property_id"), tasks_enabled: f.get("tasks_enabled") ?? undefined, stayover_every_days: g(f, "stayover_every_days"),
    stayover_skip_dnd: f.get("stayover_skip_dnd") ?? undefined, measure: g(f, "measure"), shift_start: g(f, "shift_start"), shift_end: g(f, "shift_end"),
    languages: g(f, "languages"), overload_tolerance_minutes: g(f, "overload_tolerance_minutes") || "30" });
  if (!p.success) return { status: "error", message: "Check the shift times and stayover frequency." };
  if (p.data.shift_end <= p.data.shift_start) return { status: "error", message: "The shift must end after it starts." };
  const languages = [...new Set(["en", ...p.data.languages.split(",").map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z]{2}$/.test(x))])];
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("hotel_settings").upsert({ ...p.data, languages }, { onConflict: "property_id" });
  if (error) return { status: "error", message: "Only the Owner or this hotel's GM can change these settings." };
  revalidatePath(`/hotels/${p.data.property_id}/settings`);
  return { status: "ok", message: "Saved. Tasks follow the new settings on the next sync (or press Apply now)." };
}

/** Inspection rules: the pass mark, the spot-check share, and whether arrivals are always inspected. */
export async function saveInspectionSettings(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({
    property_id: z.uuid(),
    inspection_pass_score: z.coerce.number().min(0).max(100),
    inspection_rate: z.coerce.number().int().min(0).max(100),
    inspect_arrivals: z.string().optional().transform((v) => v === "on"),
  }).safeParse({ property_id: g(f, "property_id"), inspection_pass_score: g(f, "inspection_pass_score"), inspection_rate: g(f, "inspection_rate"),
    inspect_arrivals: f.get("inspect_arrivals") ?? undefined });
  if (!p.success) return { status: "error", message: "The pass mark and the spot-check share are 0–100." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("hotel_settings").upsert(p.data, { onConflict: "property_id" });
  if (error) return { status: "error", message: "Only the Owner or this hotel's GM can change these settings." };
  revalidatePath(`/hotels/${p.data.property_id}/settings`);
  revalidatePath(`/hotels/${p.data.property_id}/quality`);
  return { status: "ok", message: "Saved. New inspections use these rules." };
}

/** The hotel's target for cleaning minutes per occupied room (empty = no target). */
export async function saveLaborTarget(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({
    property_id: z.uuid(),
    target: z.union([z.coerce.number().min(1).max(600), z.literal("")]).transform((v) => (v === "" ? null : v)),
  }).safeParse({ property_id: g(f, "property_id"), target: g(f, "target") });
  if (!p.success) return { status: "error", message: "Enter minutes between 1 and 600, or leave it empty." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("hotel_settings").upsert({ property_id: p.data.property_id, target_minutes_per_occupied_room: p.data.target }, { onConflict: "property_id" });
  if (error) return { status: "error", message: "Only the Owner or this hotel's GM can change the target." };
  revalidatePath(`/hotels/${p.data.property_id}/labor`);
  return { status: "ok", message: "Saved." };
}

export async function saveTaskRule(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({
    property_id: z.uuid(),
    event: z.enum(["departure", "stayover", "arrival", "room_move", "inspection", "block"]),
    enabled: z.string().optional().transform((v) => v === "on"),
    priority: z.enum(["low", "normal", "high", "urgent"]),
    minutes_override: z.union([z.coerce.number().int().min(1).max(600), z.literal("")]).transform((v) => (v === "" ? null : v)),
    title: z.string().trim().max(120).transform((v) => v || null),
  }).safeParse({ property_id: g(f, "property_id"), event: g(f, "event"), enabled: f.get("enabled") ?? undefined, priority: g(f, "priority"),
    minutes_override: g(f, "minutes_override"), title: g(f, "title") });
  if (!p.success) return { status: "error", message: "Check the minutes (1–600)." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("hotel_task_rules").upsert(p.data, { onConflict: "property_id,event" });
  if (error) return { status: "error", message: "Only the Owner or this hotel's GM can change the rules." };
  revalidatePath(`/hotels/${p.data.property_id}/settings`);
  return { status: "ok", message: "Rule saved." };
}

export async function saveHotelStandard(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({
    id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
    property_id: z.uuid(), room_type: z.string().trim().min(1).max(60), clean_type: z.enum(["departure", "stayover"]),
    minutes: z.coerce.number().int().min(1).max(600),
    credits: z.union([z.coerce.number().min(0).max(100), z.literal("")]).transform((v) => (v === "" ? null : v)),
  }).safeParse({ id: g(f, "id"), property_id: g(f, "property_id"), room_type: g(f, "room_type"), clean_type: g(f, "clean_type"), minutes: g(f, "minutes"), credits: g(f, "credits") });
  if (!p.success) return { status: "error", message: "Check the room type, minutes and credits." };
  const supabase = await createSupabaseServerClient();
  const { id, ...row } = p.data;
  const { error } = id
    ? await supabase.from("labor_standards").update({ minutes: row.minutes, credits: row.credits }).eq("id", id)
    : await supabase.from("labor_standards").insert({ ...row, job_kind: "hk_room" });
  if (error) return { status: "error", message: error.code === "23505" ? "That room type already has a standard; edit it instead." : "Only the Owner or this hotel's GM can change standards." };
  revalidatePath(`/hotels/${p.data.property_id}/settings`);
  return { status: "ok", message: "Saved." };
}

export type PreviewState = FormState & { plan?: { key: string; type: string; title: string; minutes: number; rank: number; windowStart: string }[]; counts?: { create: number; change: number; cancel: number } };

/** Dry run (preview) or apply now: the worker plans today's and tomorrow's room tasks. */
export async function runTaskPlan(_p: PreviewState, f: FormData): Promise<PreviewState> {
  const access = await requireAccess();
  const p = z.object({ property_id: z.uuid(), mode: z.enum(["preview", "apply"]) }).safeParse({ property_id: g(f, "property_id"), mode: g(f, "mode") });
  if (!p.success) return { status: "error", message: "Unknown hotel." };
  const supabase = await createSupabaseServerClient();
  // The worker runs with full database access, so check here that this person runs this hotel.
  if (!(await managesHotel(supabase, access, p.data.property_id))) return { status: "error", message: "Only the Owner or this hotel's GM can do this." };
  if (!isQueueConfigured()) return { status: "error", message: "The background worker isn't configured." };
  const boss = await getQueue();
  const id = await boss.send(QUEUES.hkPlan, { propertyId: p.data.property_id, dryRun: p.data.mode === "preview" });
  for (let i = 0; i < 40 && id; i++) {
    const job = await boss.getJobById(QUEUES.hkPlan, id);
    if (job?.state === "completed") {
      const out = job.output as { plan?: PreviewState["plan"]; wouldCreate?: number; wouldChange?: number; wouldCancel?: number; created?: number; updated?: number; cancelled?: number; skipped?: boolean; reason?: string };
      if (p.data.mode === "apply") {
        revalidatePath(`/hotels/${p.data.property_id}`);
        revalidatePath(`/hotels/${p.data.property_id}/assign`);
        return out.skipped ? { status: "error", message: out.reason ?? "Skipped." } : { status: "ok", message: `Applied: ${out.created ?? 0} new, ${out.updated ?? 0} changed, ${out.cancelled ?? 0} cancelled.` };
      }
      return { status: "ok", message: "Preview (nothing changed):", plan: out.plan, counts: { create: out.wouldCreate ?? 0, change: out.wouldChange ?? 0, cancel: out.wouldCancel ?? 0 } };
    }
    if (job?.state === "failed") return { status: "error", message: "The worker couldn't plan the tasks." };
    await new Promise((r) => setTimeout(r, 250));
  }
  return { status: "error", message: "The worker didn't answer in time. Is it running?" };
}

// ----------------------------------------------------------------- 5b: assignment
async function loadFor(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, propertyId: string, personId: string) {
  const { data: hotel } = await supabase.from("properties").select("timezone").eq("id", propertyId).single();
  const tz = hotel?.timezone ?? "America/New_York";
  const today = localDate(new Date(), tz);
  const [{ data: jobs }, { data: rules }, { data: off }, { data: hs }] = await Promise.all([
    supabase.from("jobs").select("id, estimated_minutes, window_start, title, created_at").eq("property_id", propertyId).eq("assignee_person_id", personId)
      .in("kind", ["hk_room", "inspection"]).not("status", "in", "(cancelled,completed)").is("archived_at", null),
    supabase.from("availability_rules").select("weekday, start_time, end_time, effective_from, effective_to").eq("person_id", personId).is("archived_at", null),
    supabase.from("time_off").select("starts_at, ends_at").eq("person_id", personId).eq("status", "approved").is("archived_at", null),
    supabase.from("hotel_settings").select("overload_tolerance_minutes").eq("property_id", propertyId).maybeSingle(),
  ]);
  const todays = (jobs ?? []).filter((j) => localDate(new Date(j.window_start), tz) === today);
  const available = availableMinutesOn(today, tz,
    (rules ?? []).map((r) => ({ weekday: r.weekday, start: r.start_time, end: r.end_time, effectiveFrom: r.effective_from, effectiveTo: r.effective_to })),
    (off ?? []).map((t) => ({ start: new Date(t.starts_at), end: new Date(t.ends_at) })));
  return { today, todays, available, tolerance: hs?.overload_tolerance_minutes ?? 30 };
}

/** Put a room task on an attendant (or back to unassigned). An overloaded attendant raises a decision on the board. */
export async function assignHkTask(input: { jobId: string; personId: string | null; propertyId: string }): Promise<{ ok: boolean; message?: string; overloaded?: boolean }> {
  await requireAccess();
  const p = z.object({ jobId: z.uuid(), personId: z.uuid().nullable(), propertyId: z.uuid() }).safeParse(input);
  if (!p.success) return { ok: false, message: "Unknown task." };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("jobs").update({ assignee_person_id: p.data.personId, status: p.data.personId ? "scheduled" : "unassigned" })
    .eq("id", p.data.jobId).eq("property_id", p.data.propertyId).in("status", ["unassigned", "scheduled", "accepted"]).select("id, title");
  if (error || !data?.length) return { ok: false, message: "Only supervisors can assign rooms, and only before they're started." };
  revalidatePath(`/hotels/${p.data.propertyId}/assign`);
  revalidatePath(`/hotels/${p.data.propertyId}`);
  if (!p.data.personId) return { ok: true };
  const load = await loadFor(supabase, p.data.propertyId, p.data.personId);
  const minutes = load.todays.reduce((a, j) => a + j.estimated_minutes, 0);
  if (overloaded([{ personId: p.data.personId, taskMinutes: minutes, availableMinutes: load.available }], load.tolerance).length === 0) return { ok: true };
  const { data: person } = await supabase.from("people").select("full_name").eq("id", p.data.personId).single();
  await requestDecision(supabase, {
    kind: "hk_overload",
    title: `${person?.full_name ?? "An attendant"} has ${Math.round(minutes)} minutes of rooms but ${load.available} minutes available today`,
    context: `Rooms today: ${load.todays.map((j) => j.title).join("; ")}.`,
    recommendation: "Move a room to someone with time left, or approve overtime.",
    options: [{ id: "keep", label: "Keep (approve overtime)", type: "approve" }, { id: "unassign_last", label: "Unassign the last room", type: "reject" }],
    homeEntityType: "hotel_assign", homeEntityId: p.data.propertyId, propertyId: p.data.propertyId, urgency: "high",
    dueAt: new Date(Date.now() + 2 * 3600_000), dedupeKey: `hk_overload:${p.data.personId}:${load.today}`,
    linked: [{ type: "person", id: p.data.personId, label: person?.full_name }, { type: "job", id: p.data.jobId, label: data[0]!.title }],
  }).catch(() => null);
  revalidatePath(`/hotels/${p.data.propertyId}/assign`);
  return { ok: true, overloaded: true, message: `${person?.full_name} is now over their hours today. A decision is on this page.` };
}

/** Give every unassigned room task on one floor to one attendant. */
export async function assignFloor(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({ property_id: z.uuid(), zone_id: z.uuid(), person_id: z.uuid(), job_ids: z.array(z.uuid()) })
    .safeParse({ property_id: g(f, "property_id"), zone_id: g(f, "zone_id"), person_id: g(f, "person_id"), job_ids: f.getAll("job_ids").map(String) });
  if (!p.success || p.data.job_ids.length === 0) return { status: "error", message: "Pick an attendant." };
  let last: { overloaded?: boolean; message?: string } = {};
  for (const jobId of p.data.job_ids) {
    last = await assignHkTask({ jobId, personId: p.data.person_id, propertyId: p.data.property_id });
  }
  return { status: "ok", message: last.overloaded ? last.message : `Assigned ${p.data.job_ids.length} rooms.` };
}

export async function skipTask(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = z.object({ job_id: z.uuid(), property_id: z.uuid(), unit_id: z.uuid(), reason: z.enum(["guest_declined", "dnd", "not_needed"]) })
    .safeParse({ job_id: g(f, "job_id"), property_id: g(f, "property_id"), unit_id: g(f, "unit_id"), reason: g(f, "reason") });
  if (!p.success) return { status: "error", message: "Unknown task." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("skip_hk_task", { p_job: p.data.job_id, p_reason: p.data.reason });
  if (error) return { status: "error", message: error.message };
  done(p.data.property_id, p.data.unit_id);
  revalidatePath(`/hotels/${p.data.property_id}/assign`);
  return { status: "ok", message: "Skipped." };
}

/** Owner, or a GM whose access covers this hotel. */
async function managesHotel(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, access: Access, propertyId: string) {
  if (access.is_owner) return true;
  const { data: prop } = await supabase.from("properties").select("name, property_groups(name)").eq("id", propertyId).maybeSingle();
  if (!prop) return false;
  const group = Array.isArray(prop.property_groups) ? prop.property_groups[0]?.name : prop.property_groups?.name;
  return access.memberships.some((m) => m.role === "gm" && (m.all_properties || m.property === prop.name || (group && m.property_group === group)));
}
