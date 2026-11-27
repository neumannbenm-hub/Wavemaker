"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Conflict } from "@bg/core";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { assignJob, previewAssignment } from "@/lib/server/scheduling";

const Input = z.object({ jobId: z.uuid(), personId: z.uuid(), force: z.boolean().optional() });

export type AssignResult = { ok: true; assigned: boolean; conflicts: Conflict[] } | { ok: false; message: string };

/** Drag-and-drop assignment: checks first; assigns when clear or when the manager confirms. */
export async function assignFromBoard(input: { jobId: string; personId: string; force?: boolean }): Promise<AssignResult> {
  await requireAccess();
  const p = Input.safeParse(input);
  if (!p.success) return { ok: false, message: "Unknown job or person." };
  const supabase = await createSupabaseServerClient();
  try {
    const res = await assignJob(supabase, p.data.jobId, p.data.personId, { force: p.data.force });
    if (res.assigned) {
      revalidatePath("/schedule");
      revalidatePath(`/jobs/${p.data.jobId}`);
    }
    return { ok: true, ...res };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Could not assign." };
  }
}

export async function previewFromBoard(input: { jobId: string; personId: string }): Promise<AssignResult> {
  await requireAccess();
  const p = Input.safeParse(input);
  if (!p.success) return { ok: false, message: "Unknown job or person." };
  const supabase = await createSupabaseServerClient();
  const { conflicts } = await previewAssignment(supabase, p.data.jobId, p.data.personId);
  return { ok: true, assigned: false, conflicts };
}

export async function unassignFromBoard(jobId: string) {
  await requireAccess();
  const id = z.uuid().parse(jobId);
  const supabase = await createSupabaseServerClient();
  await supabase.from("jobs").update({ assignee_person_id: null, status: "unassigned" }).eq("id", id);
  revalidatePath("/schedule");
}
