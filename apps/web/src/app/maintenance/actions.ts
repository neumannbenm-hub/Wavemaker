"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assertNoAccessCodes } from "@bg/core";
import type { FormState } from "@/components/action-form";
import { requireMaintenance, requireManager } from "@/lib/access";
import { saveAttachment } from "@/lib/server/uploads";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ASSET_KINDS } from "@/lib/maintenance-ui";

const g = (f: FormData, k: string) => (f.get(k) ?? "") as string;
const optUuid = z.union([z.uuid(), z.literal("")]).transform((v) => v || null);
const optDate = z.union([z.iso.date(), z.literal("")]).transform((v) => v || null);
const optText = (max: number) => z.string().trim().max(max).transform((v) => v || null);
const checkbox = z.string().optional().transform((v) => v === "on");
const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
const noCodes = (fields: Record<string, string | null | undefined>): string | null => {
  try { assertNoAccessCodes(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v ?? ""]))); return null; } catch (e) { return e instanceof Error ? e.message : "Remove the code."; }
};
const dbError = (e: { code?: string; message: string }, fallback: string) => (["23514", "P0001", "P0003"].includes(e.code ?? "") ? e.message : fallback);

// ---------------------------------------------------------------- work orders

const NewWo = z.object({
  property_id: z.uuid(), unit_id: optUuid, asset_id: optUuid,
  title: z.string().trim().min(1).max(300), body: z.string().max(5000),
  priority: z.enum(PRIORITIES), blocks_room: checkbox,
  owner_person_id: optUuid, vendor_id: optUuid, due: optDate,
});

export async function createWorkOrder(_p: FormState, f: FormData): Promise<FormState> {
  await requireMaintenance();
  // The room and equipment pickers carry "property:id" so one list can cover every property.
  const [unitProp, unit] = g(f, "unit").split(":");
  const [assetProp, asset] = g(f, "asset").split(":");
  const property = g(f, "property_id") || unitProp || assetProp || "";
  if ((unitProp && unitProp !== property) || (assetProp && assetProp !== property)) return { status: "error", message: "The room and the equipment must be at the chosen property." };
  const p = NewWo.safeParse({ property_id: property, unit_id: unit ?? "", asset_id: asset ?? "", title: g(f, "title"), body: g(f, "body"),
    priority: g(f, "priority") || "normal", blocks_room: f.get("blocks_room") ?? undefined, owner_person_id: g(f, "owner_person_id"), vendor_id: g(f, "vendor_id"), due: g(f, "due") });
  if (!p.success) return { status: "error", message: "Pick a property and say what needs doing." };
  const bad = noCodes({ title: p.data.title, body: p.data.body });
  if (bad) return { status: "error", message: bad };
  if (p.data.blocks_room && !p.data.unit_id) return { status: "error", message: "Pick the room to take out of order." };
  const supabase = await createSupabaseServerClient();
  const { due, ...row } = p.data;
  const { data, error } = await supabase.from("items").insert({
    ...row, type: "work_order", due_at: due ? `${due}T17:00:00Z` : null, source: "manual",
    category_id: (await supabase.from("work_categories").select("id").eq("slug", "maintenance").is("archived_at", null).maybeSingle()).data?.id ?? null,
  }).select("id").single();
  if (error || !data) return { status: "error", message: error ? dbError(error, "Could not create the work order. You need a role at that property.") : "Could not create the work order." };
  revalidatePath("/maintenance");
  redirect(`/maintenance/${data.id}?created=1`);
}

const UpdateWo = z.object({
  id: z.uuid(),
  status: z.enum(["open", "in_progress", "waiting", "done", "cancelled"]),
  priority: z.enum(PRIORITIES),
  owner_person_id: optUuid, vendor_id: optUuid,
  blocks_room: checkbox,
  billable: checkbox,
  cost: z.union([z.coerce.number().min(0).max(1000000), z.literal("")]).transform((v) => (v === "" ? null : Math.round(v * 100) / 100)),
  labor_minutes: z.union([z.coerce.number().int().min(0).max(100000), z.literal("")]).transform((v) => (v === "" ? null : v)),
  due: optDate, vendor_eta: optDate,
  completion_note: z.string().trim().max(4000),
});

export async function updateWorkOrder(_p: FormState, f: FormData): Promise<FormState> {
  const access = await requireMaintenance();
  const p = UpdateWo.safeParse({ id: g(f, "id"), status: g(f, "status"), priority: g(f, "priority"), owner_person_id: g(f, "owner_person_id"), vendor_id: g(f, "vendor_id"),
    blocks_room: f.get("blocks_room") ?? undefined, billable: f.get("billable") ?? undefined, cost: g(f, "cost"), labor_minutes: g(f, "labor_minutes"), due: g(f, "due"), vendor_eta: g(f, "vendor_eta"),
    completion_note: g(f, "completion_note") });
  if (!p.success) return { status: "error", message: "Check the fields (cost and minutes are numbers)." };
  const bad = noCodes({ completion_note: p.data.completion_note });
  if (bad) return { status: "error", message: bad };
  if (p.data.status === "done" && !p.data.completion_note) return { status: "error", message: "Say what was done before closing it." };
  const { id, due, ...row } = p.data;
  const supabase = await createSupabaseServerClient();
  // Maintenance staff can't reassign work or change vendors; managers can.
  const managerFields = access.is_owner || access.memberships.some((m) => ["gm", "hk_lead"].includes(m.role));
  const patch = managerFields ? { ...row, due_at: due ? `${due}T17:00:00Z` : null } : { status: row.status, cost: row.cost, labor_minutes: row.labor_minutes, completion_note: row.completion_note, vendor_eta: row.vendor_eta };
  const { data, error } = await supabase.from("items").update(patch).eq("id", id).eq("type", "work_order").select("id");
  if (error || !data?.length) return { status: "error", message: error ? dbError(error, "You can't change this work order.") : "You can't change this work order." };
  revalidatePath(`/maintenance/${id}`);
  revalidatePath("/maintenance");
  return { status: "ok", message: p.data.status === "done" ? "Closed. If it held a hotel room, the room is back as dirty (needs a clean)." : "Saved." };
}

/** The person sent the vendor request from their own email app; record when (nothing is sent from here). */
export async function markVendorRequested(f: FormData) {
  await requireMaintenance();
  const id = z.uuid().safeParse(g(f, "id"));
  if (!id.success) return;
  const supabase = await createSupabaseServerClient();
  await supabase.from("items").update({ vendor_requested_at: new Date().toISOString(), status: "waiting" }).eq("id", id.data).eq("type", "work_order");
  revalidatePath(`/maintenance/${id.data}`);
}

export async function addWorkOrderPhoto(_p: FormState, f: FormData): Promise<FormState> {
  await requireMaintenance();
  const id = z.uuid().safeParse(g(f, "id"));
  if (!id.success) return { status: "error", message: "Unknown work order." };
  const supabase = await createSupabaseServerClient();
  const { data: t } = await supabase.from("items").select("id, property_id").eq("id", id.data).eq("type", "work_order").maybeSingle();
  if (!t?.property_id) return { status: "error", message: "Unknown work order." };
  try { await saveAttachment(supabase, { file: f.get("file") as File, propertyId: t.property_id, entityType: "item", entityId: t.id }); }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Upload failed." }; }
  revalidatePath(`/maintenance/${t.id}`);
  return { status: "ok", message: "Photo added." };
}

// ---------------------------------------------------------------- parts and materials

const optMoney = z.union([z.coerce.number().min(0).max(1000000), z.literal("")]).transform((v) => (v === "" ? null : Math.round(v * 100) / 100));
const PartFromStock = z.object({ id: z.uuid(), supply_item_id: z.uuid(), quantity: z.coerce.number().int().min(1).max(100000) });
const PartBought = z.object({
  id: z.uuid(), name: z.string().trim().min(1).max(120), unit: z.string().trim().max(40),
  quantity: z.coerce.number().positive().max(100000), unit_cost: optMoney, bought_from: z.string().trim().max(120),
});

/** Record a part or material used on a work order: from this property's stock, or bought for the job. */
export async function addWorkOrderPart(_p: FormState, f: FormData): Promise<FormState> {
  await requireMaintenance();
  const fromStock = g(f, "source") === "stock";
  const supabase = await createSupabaseServerClient();
  let res;
  if (fromStock) {
    const p = PartFromStock.safeParse({ id: g(f, "id"), supply_item_id: g(f, "supply_item_id"), quantity: g(f, "quantity") });
    if (!p.success) return { status: "error", message: "Pick the part and how many (whole units)." };
    res = await supabase.rpc("add_work_order_part", { p_work_order: p.data.id, p_quantity: p.data.quantity, p_supply_item: p.data.supply_item_id });
  } else {
    const p = PartBought.safeParse({ id: g(f, "id"), name: g(f, "name"), unit: g(f, "unit"), quantity: g(f, "quantity"), unit_cost: g(f, "unit_cost"), bought_from: g(f, "bought_from") });
    if (!p.success) return { status: "error", message: "Say what was used and how much (costs are numbers)." };
    const bad = noCodes({ name: p.data.name, bought_from: p.data.bought_from });
    if (bad) return { status: "error", message: bad };
    res = await supabase.rpc("add_work_order_part", {
      p_work_order: p.data.id, p_quantity: p.data.quantity, p_name: p.data.name, p_unit: p.data.unit || "each",
      ...(p.data.unit_cost === null ? {} : { p_unit_cost: p.data.unit_cost }), ...(p.data.bought_from ? { p_bought_from: p.data.bought_from } : {}),
    });
  }
  if (res.error) return { status: "error", message: ["42501", "22023", "23514", "P0002", "P0003"].includes(res.error.code ?? "") ? res.error.message : "Could not add it." };
  revalidatePath(`/maintenance/${g(f, "id")}`);
  return { status: "ok", message: fromStock ? "Added. It came off this property's stock." : "Added." };
}

/** Take a line off (entered by mistake). Stock goes back on the shelf; the line is archived, not deleted. */
export async function removeWorkOrderPart(f: FormData) {
  await requireMaintenance();
  const part = z.uuid().safeParse(g(f, "part"));
  const wo = z.uuid().safeParse(g(f, "id"));
  if (!part.success || !wo.success) return;
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("remove_work_order_part", { p_part: part.data });
  revalidatePath(`/maintenance/${wo.data}`);
}

// ---------------------------------------------------------------- equipment

const Asset = z.object({
  id: optUuid, property_id: z.uuid(), unit_id: optUuid,
  name: z.string().trim().min(1).max(160), kind: z.enum(ASSET_KINDS), location: z.string().trim().max(120),
  make: optText(80), model: optText(80), serial_number: optText(80),
  installed_on: optDate, warranty_until: optDate, vendor_id: optUuid,
  status: z.enum(["in_service", "needs_repair", "out_of_service"]),
  notes: z.string().trim().max(4000),
});

export async function saveAsset(_p: FormState, f: FormData): Promise<FormState> {
  await requireMaintenance();
  const [unitProp, unit] = g(f, "unit").split(":");
  const property = g(f, "property_id") || unitProp || "";
  if (unitProp && unitProp !== property) return { status: "error", message: "That room is at a different property." };
  const p = Asset.safeParse({ id: g(f, "id"), property_id: property, unit_id: unit ?? "", name: g(f, "name"), kind: g(f, "kind") || "other", location: g(f, "location"),
    make: g(f, "make"), model: g(f, "model"), serial_number: g(f, "serial_number"), installed_on: g(f, "installed_on"), warranty_until: g(f, "warranty_until"),
    vendor_id: g(f, "vendor_id"), status: g(f, "status") || "in_service", notes: g(f, "notes") });
  if (!p.success) return { status: "error", message: "Give the equipment a name and pick its property." };
  const bad = noCodes({ name: p.data.name, location: p.data.location, notes: p.data.notes, serial: p.data.serial_number });
  if (bad) return { status: "error", message: bad };
  const supabase = await createSupabaseServerClient();
  const { id, ...row } = p.data;
  const res = id ? await supabase.from("assets").update(row).eq("id", id).select("id").single() : await supabase.from("assets").insert(row).select("id").single();
  if (res.error || !res.data) return { status: "error", message: res.error ? dbError(res.error, "You can't add equipment at that property.") : "Not saved." };
  revalidatePath("/maintenance/equipment");
  if (!id) redirect(`/maintenance/equipment/${res.data.id}`);
  revalidatePath(`/maintenance/equipment/${id}`);
  return { status: "ok", message: "Saved." };
}

export async function archiveAsset(f: FormData) {
  const access = await requireMaintenance();
  const id = z.uuid().safeParse(g(f, "id"));
  if (!id.success) return;
  const supabase = await createSupabaseServerClient();
  await supabase.from("assets").update({ archived_at: new Date().toISOString(), archived_by: access.person_id }).eq("id", id.data);
  revalidatePath("/maintenance/equipment");
  redirect("/maintenance/equipment");
}

export async function addAssetFile(_p: FormState, f: FormData): Promise<FormState> {
  await requireMaintenance();
  const id = z.uuid().safeParse(g(f, "id"));
  if (!id.success) return { status: "error", message: "Unknown equipment." };
  const supabase = await createSupabaseServerClient();
  const { data: a } = await supabase.from("assets").select("id, property_id").eq("id", id.data).maybeSingle();
  if (!a) return { status: "error", message: "Unknown equipment." };
  try { await saveAttachment(supabase, { file: f.get("file") as File, propertyId: a.property_id, entityType: "asset", entityId: a.id }); }
  catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Upload failed." }; }
  revalidatePath(`/maintenance/equipment/${a.id}`);
  return { status: "ok", message: "File added." };
}

// ---------------------------------------------------------------- preventive schedules

const Plan = z.object({
  id: optUuid, property_id: z.uuid(), unit_id: optUuid, asset_id: optUuid,
  work_type: z.enum(["maintenance", "deep_clean", "job"]), category_id: optUuid,
  rooms_per_run: z.union([z.coerce.number().int().min(1).max(500), z.literal("")]).transform((v) => (v === "" ? null : v)),
  estimated_minutes: z.union([z.coerce.number().int().min(1).max(10080), z.literal("")]).transform((v) => (v === "" ? null : v)),
  title: z.string().trim().min(1).max(200), body: z.string().trim().max(4000),
  every_count: z.coerce.number().int().min(1).max(365), every_unit: z.enum(["day", "week", "month", "year"]),
  next_due_on: z.iso.date(), lead_days: z.coerce.number().int().min(0).max(90),
  priority: z.enum(PRIORITIES), assignee_person_id: optUuid, vendor_id: optUuid, blocks_room: checkbox, active: checkbox,
});

/** Add or change a recurring schedule: a deep clean (optionally rotating through a hotel's rooms), another repeating job, or planned maintenance. */
export async function savePlan(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const [unitProp, unit] = g(f, "unit").split(":");
  const [assetProp, asset] = g(f, "asset").split(":");
  const property = g(f, "property_id") || unitProp || assetProp || "";
  if ((unitProp && unitProp !== property) || (assetProp && assetProp !== property)) return { status: "error", message: "The room and the equipment must be at the chosen property." };
  const p = Plan.safeParse({ id: g(f, "id"), property_id: property, unit_id: unit ?? "", asset_id: asset ?? "",
    work_type: g(f, "work_type") || "maintenance", category_id: g(f, "category_id"), rooms_per_run: g(f, "rooms_per_run"), estimated_minutes: g(f, "estimated_minutes"),
    title: g(f, "title"), body: g(f, "body"),
    every_count: g(f, "every_count") || "1", every_unit: g(f, "every_unit") || "month", next_due_on: g(f, "next_due_on"), lead_days: g(f, "lead_days") || "7",
    priority: g(f, "priority") || "normal", assignee_person_id: g(f, "assignee_person_id"), vendor_id: g(f, "vendor_id"),
    blocks_room: f.get("blocks_room") ?? undefined, active: f.get("active") ?? (g(f, "id") ? undefined : "on") });
  if (!p.success) return { status: "error", message: "Give it a name, how often, and the next due date." };
  const bad = noCodes({ title: p.data.title, body: p.data.body });
  if (bad) return { status: "error", message: bad };
  if (p.data.work_type === "job" && !p.data.category_id) return { status: "error", message: "Pick the kind of work (category)." };
  const row = {
    ...p.data,
    // Only maintenance makes work orders (vendor, equipment, taking the room out); only deep cleans rotate through rooms.
    vendor_id: p.data.work_type === "maintenance" ? p.data.vendor_id : null,
    asset_id: p.data.work_type === "maintenance" ? p.data.asset_id : null,
    blocks_room: p.data.work_type === "maintenance" ? p.data.blocks_room : false,
    category_id: p.data.work_type === "job" ? p.data.category_id : null,
    rooms_per_run: p.data.work_type === "deep_clean" && !p.data.unit_id ? p.data.rooms_per_run : null,
  };
  const { id, ...fields } = row;
  const supabase = await createSupabaseServerClient();
  const res = id ? await supabase.from("maintenance_plans").update(fields).eq("id", id).select("id") : await supabase.from("maintenance_plans").insert(fields).select("id");
  if (res.error || !res.data?.length) return { status: "error", message: res.error ? dbError(res.error, "Only this property's managers set schedules.") : "Not saved." };
  revalidatePath("/recurring");
  return { status: "ok", message: id ? "Saved." : `Schedule added. Its ${p.data.work_type === "maintenance" ? "work orders" : "jobs"} appear the set number of days before each due date.` };
}

/** Make this property's due work orders and jobs now instead of waiting for the morning run. */
export async function runPlansNow(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const prop = z.uuid().safeParse(g(f, "property_id"));
  if (!prop.success) return { status: "error", message: "Pick a property." };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("generate_maintenance_now", { p_property: prop.data });
  if (error) return { status: "error", message: error.message };
  revalidatePath("/maintenance");
  revalidatePath("/recurring");
  revalidatePath("/schedule");
  return { status: "ok", message: data ? `${data} work order${data === 1 ? "" : "s"} or job${data === 1 ? "" : "s"} made.` : "Nothing is due yet." };
}
