"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function acceptJob(formData: FormData) {
  await requireAccess();
  const id = z.uuid().parse(formData.get("job_id"));
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("job_accept", { p_job: id });
  revalidatePath(`/jobs/${id}`);
}

export async function checkIn(formData: FormData) {
  await requireAccess();
  const id = z.uuid().parse(formData.get("job_id"));
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("job_check_in", { p_job: id });
  if (error) throw new Error("Could not check in to this job.");
  await supabase.rpc("start_checklist", { p_job: id });
  redirect(`/field/jobs/${id}`);
}
