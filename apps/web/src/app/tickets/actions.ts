"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assertNoAccessCodes } from "@bg/core";
import type { FormState } from "@/components/action-form";
import { requireAccess } from "@/lib/access";
import { kindForCategory } from "@/lib/server/categories";
import { saveAttachment } from "@/lib/server/uploads";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const optUuid = z.union([z.uuid(), z.literal("")]).transform((v) => v || null);
const g = (f: FormData, k: string) => (f.get(k) ?? "") as string;
const PRIORITIES = ["low", "normal", "high", "urgent"] as const;

const NewTicket = z.object({
  property_id: z.uuid(),
  category_id: optUuid,
  title: z.string().trim().min(1).max(300),
  body: z.string().max(5000),
  priority: z.enum(PRIORITIES),
  due: z.union([z.iso.date(), z.literal("")]).transform((v) => v || null),
  vendor_id: optUuid,
});

export async function createTicket(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = NewTicket.safeParse({ property_id: g(f, "property_id"), category_id: g(f, "category_id"), title: g(f, "title"), body: g(f, "body"),
    priority: g(f, "priority") || "normal", due: g(f, "due"), vendor_id: g(f, "vendor_id") });
  if (!p.success) return { status: "error", message: "Pick a property and give the ticket a title." };
  try { assertNoAccessCodes({ title: p.data.title, body: p.data.body }); } catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Remove the code." }; }
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("items").insert({
    type: "ticket", property_id: p.data.property_id, category_id: p.data.category_id, title: p.data.title, body: p.data.body,
    priority: p.data.priority, due_at: p.data.due ? `${p.data.due}T17:00:00Z` : null, vendor_id: p.data.vendor_id, source: "manual",
  }).select("id").single();
  if (error || !data) return { status: "error", message: "Could not create the ticket. You need a role at that property." };
  revalidatePath("/tickets");
  redirect(`/tickets/${data.id}?created=1`);
}

const Update = z.object({
  id: z.uuid(),
  status: z.enum(["open", "in_progress", "waiting", "done", "cancelled"]),
  priority: z.enum(PRIORITIES),
  category_id: optUuid,
  owner_person_id: optUuid,
  vendor_id: optUuid,
  cost: z.union([z.coerce.number().min(0).max(1000000), z.literal("")]).transform((v) => (v === "" ? null : Math.round(v * 100) / 100)),
  due: z.union([z.iso.date(), z.literal("")]).transform((v) => v || null),
});

export async function updateTicket(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const p = Update.safeParse({ id: g(f, "id"), status: g(f, "status"), priority: g(f, "priority"), category_id: g(f, "category_id"),
    owner_person_id: g(f, "owner_person_id"), vendor_id: g(f, "vendor_id"), cost: g(f, "cost"), due: g(f, "due") });
  if (!p.success) return { status: "error", message: "Check the fields (cost must be a number)." };
  const { id, due, ...row } = p.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("items").update({ ...row, due_at: due ? `${due}T17:00:00Z` : null }).eq("id", id).eq("type", "ticket").select("id");
  if (error || !data?.length) return { status: "error", message: "Only managers at this property can change the ticket." };
  revalidatePath(`/tickets/${id}`);
  revalidatePath("/tickets");
  return { status: "ok", message: "Saved." };
}

export async function addTicketPhoto(_p: FormState, f: FormData): Promise<FormState> {
  await requireAccess();
  const id = z.uuid().safeParse(g(f, "id"));
  if (!id.success) return { status: "error", message: "Unknown ticket." };
  const supabase = await createSupabaseServerClient();
  const { data: t } = await supabase.from("items").select("id, property_id, is_sample").eq("id", id.data).maybeSingle();
  if (!t?.property_id) return { status: "error", message: "Unknown ticket." };
  try {
    await saveAttachment(supabase, { file: f.get("file") as File, propertyId: t.property_id, entityType: "item", entityId: t.id });
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "Upload failed." };
  }
  revalidatePath(`/tickets/${t.id}`);
  return { status: "ok", message: "Photo added." };
}

/** Turn a ticket into a scheduled job (same property and category), linked both ways. */
export async function makeJobFromTicket(f: FormData) {
  await requireAccess();
  const id = z.uuid().safeParse(g(f, "id"));
  const date = z.iso.date().safeParse(g(f, "date"));
  if (!id.success || !date.success) return;
  const supabase = await createSupabaseServerClient();
  const { data: t } = await supabase.from("items")
    .select("id, title, body, property_id, unit_id, category_id, job_id, properties(timezone), work_categories(slug, default_minutes)").eq("id", id.data).single();
  if (!t?.property_id) return;
  if (t.job_id) redirect(`/jobs/${t.job_id}`);
  const prop = Array.isArray(t.properties) ? t.properties[0] : t.properties;
  const cat = Array.isArray(t.work_categories) ? t.work_categories[0] : t.work_categories;
  const { zonedTimeToUtc } = await import("@bg/core");
  const tz = prop?.timezone ?? "America/New_York";
  const ws = zonedTimeToUtc(date.data, "09:00", tz);
  const we = zonedTimeToUtc(date.data, "17:00", tz);
  const { data: job, error } = await supabase.from("jobs").insert({
    kind: kindForCategory(cat?.slug ?? "maintenance"), category_id: t.category_id, title: t.title, property_id: t.property_id, unit_id: t.unit_id,
    window_start: ws.toISOString(), window_end: we.toISOString(), estimated_minutes: cat?.default_minutes ?? 120, notes: t.body, item_id: t.id, source: "manual",
  }).select("id").single();
  if (error || !job) return;
  await supabase.from("items").update({ job_id: job.id, status: "in_progress" }).eq("id", t.id);
  revalidatePath("/schedule");
  redirect(`/jobs/${job.id}`);
}
