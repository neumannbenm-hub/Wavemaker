"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** A supervisor takes an inspection: it becomes theirs, and opens on their phone. */
export async function takeInspection(f: FormData) {
  await requireManager();
  const id = z.uuid().safeParse(f.get("job_id"));
  if (!id.success) return;
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("take_inspection", { p_job: id.data });
  redirect(`/field/rooms/${id.data}`);
}
