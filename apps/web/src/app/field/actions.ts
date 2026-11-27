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
export async function recordPhoto(input: { runItemId: string; jobId: string; propertyId: string; path: string; contentType: string; size: number }) {
  await requireAccess();
  const p = z.object({
    runItemId: z.uuid(), jobId: z.uuid(), propertyId: z.uuid(),
    path: z.string().regex(/^[0-9a-f-]{36}\/jobs\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic)$/),
    contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/heic"]),
    size: z.number().int().min(1).max(26214400),
  }).parse(input);
  if (!p.path.startsWith(`${p.propertyId}/jobs/${p.jobId}/${p.runItemId}/`)) throw new Error("Bad photo path.");
  const supabase = await createSupabaseServerClient();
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

export async function reportProblem(_prev: FormState, formData: FormData): Promise<FormState> {
  const access = await requireAccess();
  const p = z.object({ job_id: z.uuid(), title: z.string().trim().min(3).max(200), body: z.string().max(4000), urgent: z.string().optional() })
    .safeParse({ job_id: formData.get("job_id"), title: formData.get("title"), body: formData.get("body") ?? "", urgent: formData.get("urgent") ?? undefined });
  if (!p.success) return { status: "error", message: "Describe the problem in a few words." };
  try {
    assertNoAccessCodes({ title: p.data.title, body: p.data.body });
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "Remove the code." };
  }
  const supabase = await createSupabaseServerClient();
  const urgent = p.data.urgent === "yes";
  const { data: itemId, error } = await supabase.rpc("report_problem", { p_job: p.data.job_id, p_title: p.data.title, p_body: p.data.body, p_urgent: urgent });
  if (error || !itemId) return { status: "error", message: "Could not send the report." };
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
  return { status: "ok", message: urgent ? "Reported. Your manager has been alerted." : "Reported. Thanks!" };
}
