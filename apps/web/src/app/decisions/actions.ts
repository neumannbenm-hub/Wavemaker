"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertNoAccessCodes } from "@bg/core";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { answerAndExecute, homePath } from "@/lib/server/decisions";

export type AnswerState = { status: "idle" | "ok" | "error"; message?: string };

const Input = z.object({ decision_id: z.uuid(), option: z.string().min(1).max(120), text: z.string().max(2000).optional() });

/** Answer a decision right where it lives; the app then carries it out. */
export async function answerDecision(_prev: AnswerState, formData: FormData): Promise<AnswerState> {
  await requireAccess();
  const p = Input.safeParse({ decision_id: formData.get("decision_id"), option: formData.get("option"), text: formData.get("text") || undefined });
  if (!p.success) return { status: "error", message: "Pick an option." };
  try {
    if (p.data.text) assertNoAccessCodes(p.data.text);
    const supabase = await createSupabaseServerClient();
    const { ok, result } = await answerAndExecute(supabase, p.data.decision_id, { option: p.data.option, text: p.data.text });
    const { data: d } = await supabase.from("decisions").select("home_entity_type, home_entity_id").eq("id", p.data.decision_id).single();
    if (d) revalidatePath(homePath(d.home_entity_type, d.home_entity_id).split("#")[0]!);
    revalidatePath("/schedule");
    revalidatePath("/");
    return ok ? { status: "ok", message: "Done." } : { status: "error", message: `Answered, but carrying it out failed: ${String(result.error ?? "")}` };
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "Could not answer." };
  }
}
