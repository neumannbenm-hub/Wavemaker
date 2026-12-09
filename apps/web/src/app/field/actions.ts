"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assertNoAccessCodes } from "@bg/core";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { queueAlert } from "@/lib/server/alerts";

export type FormState = { status: "idle" | "ok" | "error"; message?: string };

export async function toggleChecklistItem(runItemId: string, checked: boolean, jobId: string) {
  await requireAccess();
  const id = z.uuid().parse(runItemId);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_checklist_item", { p_run_item: id, p_checked: checked });
  if (error) throw new Error("Could not save.");
  revalidatePath(`/field/jobs/${z.uuid().parse(jobId)}`);
}

/** Record a photo that the phone already uploaded to private storage. */
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"] as const;

/**
 * Save the attachment row for a photo the phone has uploaded: a checklist photo
 * (`runItemId`) or a photo on a problem report (`itemId`, a report you made).
 */
export async function recordPhoto(input: { runItemId?: string; itemId?: string; jobId: string; propertyId: string; path: string; contentType: string; size: number }) {
  await requireAccess();
  const supabase = await createSupabaseServerClient();
  if (input.itemId) {
    const p = z.object({
      itemId: z.uuid(), jobId: z.uuid(), propertyId: z.uuid(),
      path: z.string().regex(/^[0-9a-f-]{36}\/items\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic)$/),
      contentType: z.enum(PHOTO_TYPES), size: z.number().int().min(1).max(26214400),
    }).parse(input);
    if (!p.path.startsWith(`${p.propertyId}/items/${p.itemId}/`)) throw new Error("Bad photo path.");
    // Only on a report you can see that belongs to this property (your own, via the database's rules).
    const { data: item } = await supabase.from("items").select("id, property_id").eq("id", p.itemId).maybeSingle();
    if (!item || item.property_id !== p.propertyId) throw new Error("Unknown report.");
    const { error } = await supabase.from("attachments").insert({
      path: p.path, property_id: p.propertyId, entity_type: "item", entity_id: p.itemId, content_type: p.contentType, size_bytes: p.size,
    });
    if (error && error.code !== "23505") throw new Error("Could not record the photo.");
    revalidatePath(`/field/jobs/${p.jobId}`);
    return;
  }
  const p = z.object({
    runItemId: z.uuid(), jobId: z.uuid(), propertyId: z.uuid(),
    path: z.string().regex(/^[0-9a-f-]{36}\/jobs\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic)$/),
    contentType: z.enum(PHOTO_TYPES),
    size: z.number().int().min(1).max(26214400),
  }).parse(input);
  if (!p.path.startsWith(`${p.propertyId}/jobs/${p.jobId}/${p.runItemId}/`)) throw new Error("Bad photo path.");
  const { error } = await supabase.from("attachments").insert({
    path: p.path, property_id: p.propertyId, entity_type: "checklist_run_item", entity_id: p.runItemId, content_type: p.contentType, size_bytes: p.size,
  });
  if (error && error.code !== "23505") throw new Error("Could not record the photo.");
  revalidatePath(`/field/jobs/${p.jobId}`);
}

export async function completeJob(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAccess();
  const id = z.uuid().safeParse(formData.get("job_id"));
  if (!id.success) return { status: "error", message: "Unknown job." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("complete_job", { p_job: id.data });
  if (error) return { status: "error", message: error.code === "P0007" ? error.message : "Could not finish the job." };
  revalidatePath("/field");
  redirect("/field?done=1");
}

export type ProblemResult = { status: "ok" | "error"; message: string; itemId?: string };

/** A problem found on a job (broken, damaged, missing, other). Photos are uploaded afterwards and attached to it. */
export async function reportProblem(formData: FormData): Promise<ProblemResult> {
  const access = await requireAccess();
  const p = z.object({
    job_id: z.uuid(), kind: z.enum(["broken", "damaged", "missing", "other"]),
    title: z.string().trim().min(3).max(200), body: z.string().max(4000), urgent: z.string().optional(),
  }).safeParse({ job_id: formData.get("job_id"), kind: formData.get("kind") ?? "other", title: formData.get("title"), body: formData.get("body") ?? "", urgent: formData.get("urgent") ?? undefined });
  if (!p.success) return { status: "error", message: "describe" };
  try {
    assertNoAccessCodes({ title: p.data.title, body: p.data.body });
  } catch {
    return { status: "error", message: "code" };
  }
  const supabase = await createSupabaseServerClient();
  const urgent = p.data.urgent === "yes";
  const { data: itemId, error } = await supabase.rpc("report_problem", { p_job: p.data.job_id, p_title: p.data.title, p_body: p.data.body, p_urgent: urgent, p_kind: p.data.kind });
  if (error || !itemId) return { status: "error", message: "failed" };
  // Alert the people who manage this property (urgent problems only).
  if (urgent) {
    const { data: job } = await supabase.from("jobs").select("property_id, properties(name)").eq("id", p.data.job_id).single();
    const { data: managers } = await supabase.rpc("property_managers", { p_property: job!.property_id });
    const name = (Array.isArray(job?.properties) ? job?.properties[0] : job?.properties)?.name ?? "a property";
    for (const m of (managers ?? []) as { person_id: string }[]) {
      if (m.person_id === access.person_id) continue;
      await queueAlert({ personId: m.person_id, alertType: "urgent_problem", title: `Urgent problem at ${name}`, linkPath: `/jobs/${p.data.job_id}`, urgent: true });
    }
  }
  revalidatePath(`/field/jobs/${p.data.job_id}`);
  return { status: "ok", message: urgent ? "urgent" : "sent", itemId: itemId as string };
}

// ---------------------------------------------------------------------------
// Time clocks: the day clock and the project clock (the database checks who and what).
// ---------------------------------------------------------------------------
/** Errors whose message is written for the person (from the database checks). */
const CLOCK_ERRORS = new Set(["P0001", "42501", "22023"]);

function refreshClockPages(jobId?: string | null, itemId?: string | null) {
  revalidatePath("/");
  revalidatePath("/field");
  revalidatePath("/maintenance");
  if (jobId) revalidatePath(`/field/jobs/${jobId}`);
  if (itemId) revalidatePath(`/maintenance/${itemId}`);
}

export async function clockIn(): Promise<FormState> {
  await requireAccess();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("clock_in", {});
  if (error) return { status: "error", message: "Couldn't clock in. Try again." };
  refreshClockPages();
  return { status: "ok" };
}

export async function clockOut(): Promise<FormState> {
  await requireAccess();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("clock_out", {});
  if (error) return { status: "error", message: CLOCK_ERRORS.has(error.code) ? error.message : "Couldn't clock out. Try again." };
  refreshClockPages();
  return { status: "ok" };
}

const Target = z.object({ job_id: z.uuid().optional(), item_id: z.uuid().optional() })
  .refine((v) => Boolean(v.job_id) !== Boolean(v.item_id), "Pick one job or work order.");

export async function projectClock(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAccess();
  const p = Target.safeParse({ job_id: formData.get("job_id") || undefined, item_id: formData.get("item_id") || undefined });
  const action = formData.get("op");
  if (!p.success || (action !== "start" && action !== "pause")) return { status: "error", message: "Unknown job." };
  const supabase = await createSupabaseServerClient();
  const args = { p_job: p.data.job_id ?? undefined, p_item: p.data.item_id ?? undefined };
  const { error } = action === "start"
    ? await supabase.rpc("project_clock_start", args)
    : await supabase.rpc("project_clock_pause", args);
  if (error) return { status: "error", message: CLOCK_ERRORS.has(error.code) ? error.message : "Couldn't update the timer. Try again." };
  refreshClockPages(p.data.job_id, p.data.item_id);
  return { status: "ok" };
}
