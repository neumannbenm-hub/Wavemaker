"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type FormState = { status: "idle" | "ok" | "error"; message?: string };
const Id = z.uuid();

/** Replace a person's weekly availability (their own, or someone they manage; RLS decides). */
export async function saveAvailability(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAccess();
  const personId = Id.safeParse(formData.get("person_id"));
  if (!personId.success) return { status: "error", message: "Unknown person." };
  const rows: { person_id: string; weekday: number; start_time: string; end_time: string }[] = [];
  for (let d = 0; d < 7; d++) {
    if (formData.get(`on_${d}`) !== "on") continue;
    const s = String(formData.get(`start_${d}`) ?? "");
    const e = String(formData.get(`end_${d}`) ?? "");
    if (!/^\d{2}:\d{2}$/.test(s) || !/^\d{2}:\d{2}$/.test(e) || e <= s) return { status: "error", message: "Each day needs a start before its end." };
    rows.push({ person_id: personId.data, weekday: d, start_time: s, end_time: e });
  }
  const supabase = await createSupabaseServerClient();
  // Old rules are archived, never deleted.
  const { error: archErr } = await supabase.from("availability_rules").update({ archived_at: new Date().toISOString() }).eq("person_id", personId.data).is("archived_at", null);
  if (archErr) return { status: "error", message: "You can't change this person's availability." };
  if (rows.length) {
    const { error } = await supabase.from("availability_rules").insert(rows);
    if (error) return { status: "error", message: "Could not save availability." };
  }
  revalidatePath(`/people/${personId.data}`);
  revalidatePath("/me");
  return { status: "ok", message: "Saved." };
}

export async function requestTimeOff(_prev: FormState, formData: FormData): Promise<FormState> {
  const access = await requireAccess();
  const p = z.object({ start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().max(300) })
    .safeParse({ start: formData.get("start"), end: formData.get("end"), reason: formData.get("reason") ?? "" });
  if (!p.success || p.data.end < p.data.start) return { status: "error", message: "Pick a start and end date." };
  const supabase = await createSupabaseServerClient();
  const end = new Date(`${p.data.end}T00:00:00`);
  end.setDate(end.getDate() + 1);
  const { error } = await supabase.from("time_off").insert({
    person_id: access.person_id, starts_at: new Date(`${p.data.start}T00:00:00`).toISOString(), ends_at: end.toISOString(), reason: p.data.reason, status: "requested",
  });
  if (error) return { status: "error", message: "Could not send the request." };
  revalidatePath("/me");
  return { status: "ok", message: "Request sent to your manager." };
}

export async function decideTimeOff(formData: FormData) {
  const access = await requireAccess();
  const id = Id.parse(formData.get("time_off_id"));
  const status = z.enum(["approved", "denied"]).parse(formData.get("status"));
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("time_off").update({ status, decided_by: access.person_id, decided_at: new Date().toISOString() }).eq("id", id).select("person_id").single();
  if (data) revalidatePath(`/people/${data.person_id}`);
}

export async function saveSkills(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAccess();
  const personId = Id.safeParse(formData.get("person_id"));
  if (!personId.success) return { status: "error", message: "Unknown person." };
  const skills = String(formData.get("skills") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 20);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("people").update({ skills }).eq("id", personId.data).select("id");
  if (error || !data?.length) return { status: "error", message: "Only the Owner can change skills." };
  revalidatePath(`/people/${personId.data}`);
  return { status: "ok", message: "Saved." };
}

/** Whether this person uses the day clock (clock in and out). Owner only; the database checks too. */
export async function setUsesTimeClock(formData: FormData) {
  await requireAccess();
  const personId = Id.parse(formData.get("person_id"));
  const on = formData.get("on") === "yes";
  const supabase = await createSupabaseServerClient();
  await supabase.from("people").update({ uses_time_clock: on }).eq("id", personId);
  revalidatePath(`/people/${personId}`);
}
