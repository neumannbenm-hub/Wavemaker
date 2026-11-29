"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertNoAccessCodes } from "@bg/core";
import type { FormState } from "@/components/action-form";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const g = (f: FormData, k: string) => (f.get(k) ?? "") as string;
const path = (id: string) => `/hotels/${id}/checklists`;

/** Make this hotel's own copy of a checklist (optionally for one room type) to edit. */
export async function copyTemplate(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = z.object({ property_id: z.uuid(), template_id: z.uuid(), room_type: z.string().trim().max(60) })
    .safeParse({ property_id: g(f, "property_id"), template_id: g(f, "template_id"), room_type: g(f, "room_type") });
  if (!p.success) return { status: "error", message: "Pick a checklist." };
  const supabase = await createSupabaseServerClient();
  const { data: src } = await supabase.from("checklist_templates").select("name, job_kind, task_type, checklist_template_items(position, section, section_i18n, label, label_i18n, requires_photo, item_type, weight, critical, on_fail, archived_at)")
    .eq("id", p.data.template_id).single();
  if (!src) return { status: "error", message: "Checklist not found." };
  const { data: t, error } = await supabase.from("checklist_templates").insert({
    name: `${src.name}${p.data.room_type ? ` (${p.data.room_type})` : ""}`, job_kind: src.job_kind, task_type: src.task_type,
    property_id: p.data.property_id, room_type: p.data.room_type || null,
  }).select("id").single();
  if (error || !t) return { status: "error", message: "Only the Owner or this hotel's managers can do this." };
  const items = (src.checklist_template_items ?? []).filter((i) => !i.archived_at)
    .map((i) => ({ template_id: t.id, position: i.position, section: i.section, section_i18n: i.section_i18n, label: i.label, label_i18n: i.label_i18n, requires_photo: i.requires_photo, item_type: i.item_type, weight: i.weight, critical: i.critical, on_fail: i.on_fail }));
  if (items.length) await supabase.from("checklist_template_items").insert(items);
  revalidatePath(path(p.data.property_id));
  return { status: "ok", message: "Copied. Edit it below; this hotel now uses its own copy." };
}

const Item = z.object({
  id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  template_id: z.uuid(), property_id: z.uuid(),
  section: z.string().trim().max(80), section_es: z.string().trim().max(80),
  label: z.string().trim().min(1).max(200), label_es: z.string().trim().max(200),
  requires_photo: z.string().optional().transform((v) => v === "on"),
  position: z.coerce.number().int().min(0).max(10000),
  weight: z.coerce.number().min(0).max(100),
  critical: z.string().optional().transform((v) => v === "on"),
  on_fail: z.enum(["reclean", "work_order", "note"]),
});

/** Add or edit one checklist item, with its Spanish wording. */
export async function saveTemplateItem(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = Item.safeParse({ id: g(f, "id"), template_id: g(f, "template_id"), property_id: g(f, "property_id"), section: g(f, "section"), section_es: g(f, "section_es"),
    label: g(f, "label"), label_es: g(f, "label_es"), requires_photo: f.get("requires_photo") ?? undefined, position: g(f, "position") || "100",
    weight: g(f, "weight") || "1", critical: f.get("critical") ?? undefined, on_fail: g(f, "on_fail") || "reclean" });
  if (!p.success) return { status: "error", message: "Give the item a name." };
  try { assertNoAccessCodes({ label: p.data.label, label_es: p.data.label_es }); } catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Remove the code." }; }
  const supabase = await createSupabaseServerClient();
  const row = {
    template_id: p.data.template_id, position: p.data.position, section: p.data.section, label: p.data.label, requires_photo: p.data.requires_photo,
    weight: p.data.weight, critical: p.data.critical, on_fail: p.data.on_fail,
    section_i18n: p.data.section_es ? { es: p.data.section_es } : {}, label_i18n: p.data.label_es ? { es: p.data.label_es } : {},
  };
  const { error } = p.data.id ? await supabase.from("checklist_template_items").update(row).eq("id", p.data.id) : await supabase.from("checklist_template_items").insert(row);
  if (error) return { status: "error", message: error.code === "P0001" ? error.message : "Only the Owner or this hotel's managers can edit this checklist." };
  revalidatePath(path(p.data.property_id));
  return { status: "ok", message: p.data.id ? "Saved." : "Item added." };
}

export async function retireTemplateItem(f: FormData) {
  const access = await requireManager();
  const id = z.uuid().safeParse(g(f, "id"));
  const prop = z.uuid().safeParse(g(f, "property_id"));
  if (!id.success || !prop.success) return;
  const supabase = await createSupabaseServerClient();
  await supabase.from("checklist_template_items").update({ archived_at: new Date().toISOString(), archived_by: access.person_id }).eq("id", id.data);
  revalidatePath(path(prop.data));
}

/** A reference photo: what the finished item should look like. */
export async function uploadReference(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = z.object({ id: z.uuid(), property_id: z.uuid() }).safeParse({ id: g(f, "id"), property_id: g(f, "property_id") });
  const file = f.get("file") as File | null;
  if (!p.success || !file || file.size === 0) return { status: "error", message: "Choose a photo." };
  if (!["image/jpeg", "image/png", "image/webp", "image/heic"].includes(file.type) || file.size > 10 * 1024 * 1024) return { status: "error", message: "A photo up to 10 MB." };
  const supabase = await createSupabaseServerClient();
  const key = `${p.data.property_id}/checklists/${p.data.id}/${crypto.randomUUID()}.${file.type.split("/")[1]}`;
  const { error: up } = await supabase.storage.from("attachments").upload(key, file, { contentType: file.type });
  if (up) return { status: "error", message: "Upload failed." };
  const { error } = await supabase.from("checklist_template_items").update({ reference_path: key }).eq("id", p.data.id);
  if (error) return { status: "error", message: "Only this hotel's managers can do this." };
  revalidatePath(path(p.data.property_id));
  return { status: "ok", message: "Reference photo added." };
}

/** Lost & found: match to a guest stay, record what happened, add notes. */
export async function updateLostFound(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = z.object({
    id: z.uuid(), property_id: z.uuid(), status: z.enum(["logged", "matched", "returned", "disposed"]),
    matched_reservation_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
    storage_spot: z.string().trim().max(120), notes: z.string().max(2000),
  }).safeParse({ id: g(f, "id"), property_id: g(f, "property_id"), status: g(f, "status"), matched_reservation_id: g(f, "matched_reservation_id"),
    storage_spot: g(f, "storage_spot"), notes: g(f, "notes") });
  if (!p.success) return { status: "error", message: "Check the fields." };
  try { assertNoAccessCodes({ notes: p.data.notes, storage: p.data.storage_spot }); } catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Remove the code." }; }
  const supabase = await createSupabaseServerClient();
  const { id, property_id, ...row } = p.data;
  const { error } = await supabase.from("lost_found_items").update({ ...row, storage_spot: row.storage_spot || null, status: row.matched_reservation_id && row.status === "logged" ? "matched" : row.status }).eq("id", id);
  if (error) return { status: "error", message: "Only this hotel's supervisors can update lost & found." };
  revalidatePath(`/hotels/${property_id}/lost-found`);
  return { status: "ok", message: "Saved." };
}

/** A checklist that has been used is never edited in place: copy it as the next version and retire the old one. */
export async function newChecklistVersion(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = z.object({ template_id: z.uuid(), property_id: z.uuid() }).safeParse({ template_id: g(f, "template_id"), property_id: g(f, "property_id") });
  if (!p.success) return { status: "error", message: "Checklist not found." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("new_checklist_version", { p_template: p.data.template_id });
  if (error) return { status: "error", message: error.message };
  revalidatePath(path(p.data.property_id));
  return { status: "ok", message: "New version started. Past inspections keep the version they used." };
}
