"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { QUEUES } from "@bg/core";
import { toE164 } from "@bg/integrations";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getQueue, isQueueConfigured } from "@/lib/server/queue";

export type FormState = { status: "idle" | "ok" | "error"; message?: string };

export async function startSmsOptIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const access = await requireAccess();
  const phone = toE164(String(formData.get("phone") ?? ""));
  if (!phone) return { status: "error", message: "Enter a mobile number, e.g. (555) 010-0100." };
  if (formData.get("consent") !== "yes") return { status: "error", message: "Tick the box to agree to receive work alerts by text." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_sms_phone", { p_phone: phone });
  if (error) return { status: "error", message: "Could not save the number." };
  if (isQueueConfigured()) await (await getQueue()).send(QUEUES.smsConfirm, { personId: access.person_id });
  revalidatePath("/me");
  return { status: "ok", message: "We texted you a 6-digit code. Enter it below." };
}

export async function confirmSms(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAccess();
  const code = String(formData.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(code)) return { status: "error", message: "Enter the 6-digit code." };
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("confirm_sms_opt_in", { p_code: code });
  if (!data) return { status: "error", message: "That code didn't match or has expired." };
  revalidatePath("/me");
  return { status: "ok", message: "Text alerts are on." };
}

export async function stopSms() {
  await requireAccess();
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("sms_opt_out");
  revalidatePath("/me");
}

const ALERT_TYPES = ["job_assigned", "job_changed", "urgent_problem", "decision_new", "decision_reminder", "decision_escalation", "integration_failure", "vendor_document_expiring", "claim_deadline"] as const;

export async function savePreferences(_prev: FormState, formData: FormData): Promise<FormState> {
  const access = await requireAccess();
  const q = z.object({
    quiet_start: z.string().regex(/^\d{2}:\d{2}$/).or(z.literal("")),
    quiet_end: z.string().regex(/^\d{2}:\d{2}$/).or(z.literal("")),
    timezone: z.string().min(3).max(60),
  }).safeParse({ quiet_start: formData.get("quiet_start") ?? "", quiet_end: formData.get("quiet_end") ?? "", timezone: formData.get("timezone") });
  if (!q.success) return { status: "error", message: "Check the quiet hours." };
  const supabase = await createSupabaseServerClient();
  const { error: e1 } = await supabase.from("user_preferences").upsert({
    person_id: access.person_id,
    quiet_hours_start: q.data.quiet_start || null,
    quiet_hours_end: q.data.quiet_end || null,
    timezone: q.data.timezone,
    allow_urgent_during_quiet_hours: formData.get("allow_urgent") === "on",
    daily_digest: formData.get("daily_digest") === "on",
  }, { onConflict: "person_id" });
  if (e1) return { status: "error", message: "Could not save quiet hours." };
  const rows = ALERT_TYPES.map((t) => ({
    person_id: access.person_id,
    alert_type: t,
    channels: (["sms", "push", "email"] as const).filter((c) => formData.get(`${t}:${c}`) === "on"),
  }));
  const { error: e2 } = await supabase.from("notification_preferences").upsert(rows, { onConflict: "person_id,alert_type" });
  if (e2) return { status: "error", message: "Could not save alert choices." };
  revalidatePath("/me");
  return { status: "ok", message: "Saved." };
}
