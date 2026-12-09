"use server";
import { kindForCategory } from "@/lib/server/categories";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assertNoAccessCodes, type Conflict } from "@bg/core";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requestDecision } from "@/lib/server/decisions";
import { assignJob } from "@/lib/server/scheduling";

export type AssignState = { status: "idle" | "ok" | "error" | "conflicts"; message?: string; conflicts?: Conflict[] };

export async function assignOnJobPage(_prev: AssignState, formData: FormData): Promise<AssignState> {
  await requireAccess();
  const p = z.object({ job_id: z.uuid(), person_id: z.uuid(), force: z.string().optional() })
    .safeParse({ job_id: formData.get("job_id"), person_id: formData.get("person_id"), force: formData.get("force") ?? undefined });
  if (!p.success) return { status: "error", message: "Pick a person." };
  const supabase = await createSupabaseServerClient();
  try {
    const res = await assignJob(supabase, p.data.job_id, p.data.person_id, { force: p.data.force === "yes" });
    revalidatePath(`/jobs/${p.data.job_id}`);
    revalidatePath("/schedule");
    if (!res.assigned) return { status: "conflicts", conflicts: res.conflicts };
    return { status: "ok", message: res.conflicts.length ? "Assigned. A conflict decision was added below." : "Assigned." };
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "Could not assign." };
  }
}

/** Ask for approval of an assignment instead of assigning directly (used by agents in Phase 2). */
export async function requestAssignmentApproval(_prev: AssignState, formData: FormData): Promise<AssignState> {
  await requireAccess();
  const p = z.object({ job_id: z.uuid(), person_id: z.uuid() }).safeParse({ job_id: formData.get("job_id"), person_id: formData.get("person_id") });
  if (!p.success) return { status: "error", message: "Pick a person." };
  const supabase = await createSupabaseServerClient();
  const [{ data: job }, { data: person }] = await Promise.all([
    supabase.from("jobs").select("id, title, property_id, window_start").eq("id", p.data.job_id).single(),
    supabase.from("people").select("id, full_name").eq("id", p.data.person_id).single(),
  ]);
  if (!job || !person) return { status: "error", message: "Job or person not found." };
  await requestDecision(supabase, {
    kind: "job_assignment",
    title: `Assign ${person.full_name} to ${job.title}?`,
    context: "Requested from the job page.",
    recommendation: `Assign ${person.full_name}.`,
    options: [{ id: "approve", label: "Approve assignment", type: "approve" }, { id: "reject", label: "Don't assign", type: "reject" }],
    homeEntityType: "job", homeEntityId: job.id, propertyId: job.property_id,
    dueAt: new Date(Math.min(new Date(job.window_start).getTime(), Date.now() + 24 * 3600_000)),
    dedupeKey: `job_assignment:${job.id}:${person.id}`,
    linked: [{ type: "person", id: person.id, label: person.full_name }],
  });
  revalidatePath(`/jobs/${job.id}`);
  return { status: "ok", message: "Sent for approval." };
}

const NewJob = z.object({
  category_id: z.uuid(),
  title: z.string().trim().min(1).max(200),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start_time: z.string().regex(/^\d{2}:\d{2}$/),
  end_time: z.string().regex(/^\d{2}:\d{2}$/),
  estimated_minutes: z.coerce.number().int().min(15).max(2880),
  notes: z.string().max(2000),
  required_skills: z.string().max(200),
  confirmed: z.string().optional(),
});

export type NewJobState = {
  status: "idle" | "confirm" | "error" | "ok";
  message?: string;
  properties?: string[];
  /** Echoed back so the confirm step can resubmit the same job. */
  values?: Record<string, string>;
  propertyIds?: string[];
};

/**
 * Create one job, or the same job across several properties (bulk, e.g. a
 * seasonal project). Bulk creation shows the list first; jobs are created
 * only after a person confirms it.
 */
export async function createJobs(_prev: NewJobState, formData: FormData): Promise<NewJobState> {
  await requireAccess();
  const parsed = NewJob.safeParse({
    category_id: formData.get("category_id"), title: formData.get("title"), date: formData.get("date"),
    start_time: formData.get("start_time"), end_time: formData.get("end_time"),
    estimated_minutes: formData.get("estimated_minutes"), notes: formData.get("notes") ?? "",
    required_skills: formData.get("required_skills") ?? "", confirmed: formData.get("confirmed") ?? undefined,
  });
  if (!parsed.success) return { status: "error", message: "Check the category, title, date, times and length." };
  const propertyIds = formData.getAll("property_ids").map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x));
  if (propertyIds.length === 0) return { status: "error", message: "Pick at least one property." };
  const j = parsed.data;
  try {
    assertNoAccessCodes({ title: j.title, notes: j.notes });
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "Remove the code." };
  }
  const supabase = await createSupabaseServerClient();
  const { data: category } = await supabase.from("work_categories").select("id, slug").eq("id", j.category_id).is("archived_at", null).maybeSingle();
  if (!category) return { status: "error", message: "Pick a category." };
  const { data: props } = await supabase.from("properties").select("id, name, timezone, status").in("id", propertyIds);
  const active = (props ?? []).filter((p) => p.status === "active");
  if (active.length > 1 && j.confirmed !== "yes") {
    return {
      status: "confirm",
      properties: active.map((p) => p.name),
      message: `This will create ${active.length} jobs. Check the list, then confirm.`,
      values: { category_id: j.category_id, title: j.title, date: j.date, start_time: j.start_time, end_time: j.end_time, estimated_minutes: String(j.estimated_minutes), notes: j.notes, required_skills: j.required_skills },
      propertyIds: active.map((p) => p.id),
    };
  }
  const { zonedTimeToUtc } = await import("@bg/core");
  const rows = active.map((p) => {
    const ws = zonedTimeToUtc(j.date, j.start_time, p.timezone);
    let we = zonedTimeToUtc(j.date, j.end_time, p.timezone);
    if (we <= ws) we = new Date(ws.getTime() + j.estimated_minutes * 60_000);
    return {
      kind: kindForCategory(category.slug), category_id: category.id, title: `${j.title}`, property_id: p.id, window_start: ws.toISOString(), window_end: we.toISOString(),
      estimated_minutes: j.estimated_minutes, notes: j.notes, source: active.length > 1 ? "bulk" : "manual",
      required_skills: j.required_skills.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
    };
  });
  const { data, error } = await supabase.from("jobs").insert(rows).select("id");
  if (error || !data?.length) return { status: "error", message: "Could not create the job(s). Only managers at those properties can." };
  revalidatePath("/schedule");
  if (data.length === 1) redirect(`/jobs/${data[0]!.id}`);
  return { status: "ok", message: `Created ${data.length} jobs.` };
}

/** Change a job's work category (managers; the database checks they manage the property). */
export async function setJobCategory(_prev: { status: "idle" | "ok" | "error"; message?: string }, formData: FormData): Promise<{ status: "idle" | "ok" | "error"; message?: string }> {
  await requireAccess();
  const p = z.object({ job_id: z.uuid(), category_id: z.uuid() }).safeParse({ job_id: formData.get("job_id"), category_id: formData.get("category_id") });
  if (!p.success) return { status: "error", message: "Pick a category." };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("jobs").update({ category_id: p.data.category_id }).eq("id", p.data.job_id).select("id");
  if (error || !data?.length) return { status: "error", message: "Only managers at this property can change the category." };
  revalidatePath(`/jobs/${p.data.job_id}`);
  revalidatePath("/schedule");
  return { status: "ok", message: "Category changed." };
}
