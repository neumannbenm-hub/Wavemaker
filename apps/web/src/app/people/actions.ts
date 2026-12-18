"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess, requireOwner } from "@/lib/access";
import { publicEnv } from "@/lib/public-env";
import { sendSignInInvite, type InviteResult } from "@/lib/server/auth-admin";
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

const ROLES = ["gm", "hk_lead", "cleaner", "maintenance", "contractor", "hotel_staff"] as const;
const AddPerson = z.object({
  full_name: z.string().trim().min(1).max(200),
  email: z.email().max(254),
  phone: z.string().trim().max(40).optional(),
  role: z.enum(ROLES),
  where: z.string().regex(/^(all|p:[0-9a-f-]{36}|g:[0-9a-f-]{36})$/),
  employment_type: z.enum(["employee", "contractor"]),
  language: z.enum(["en", "es"]),
});

function inviteNote(name: string, email: string, result: InviteResult): string {
  switch (result) {
    case "sent":
      return `Added ${name}. A sign-in invitation is on its way to ${email}.`;
    case "already":
      return `Added ${name}. They already have a sign-in, so they can sign in now at ${publicEnv.siteUrl} with ${email}.`;
    case "not_configured":
      return `Added ${name}, but invitations aren't switched on yet (see the note at the top). Once they are, press "Send sign-in invite" on their page.`;
    case "rate_limited":
      return `Added ${name}, but the sign-in email limit was reached. Press "Send sign-in invite" on their page in an hour.`;
    default:
      return `Added ${name}, but the invitation email didn't go out. Press "Send sign-in invite" on their page to try again.`;
  }
}

/** Owner only: add a person with one role and place, then email them a sign-in invitation. */
export async function addPerson(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireOwner();
  const parsed = AddPerson.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: "Check the name, email, role and where they work." };
  const v = parsed.data;
  const email = v.email.trim().toLowerCase();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("add_person", {
    p_full_name: v.full_name,
    p_email: email,
    p_role: v.role,
    p_property: v.where.startsWith("p:") ? v.where.slice(2) : undefined,
    p_group: v.where.startsWith("g:") ? v.where.slice(2) : undefined,
    p_all_properties: v.where === "all",
    p_phone: v.phone || undefined,
    p_employment_type: v.employment_type,
    p_language: v.language,
  });
  if (error) {
    const known = ["42501", "22023", "23505"].includes(error.code ?? "");
    return { status: "error", message: known ? error.message : "Could not add them. Check the details and try again." };
  }
  revalidatePath("/people");
  return { status: "ok", message: inviteNote(v.full_name, email, await sendSignInInvite(email)) };
}

/** Owner only: (re)send the sign-in invitation to someone who hasn't signed in yet. */
export async function resendInvite(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireOwner();
  const personId = Id.safeParse(formData.get("person_id"));
  if (!personId.success) return { status: "error", message: "Unknown person." };
  const supabase = await createSupabaseServerClient();
  const { data: person } = await supabase.from("people").select("full_name, email, user_id").eq("id", personId.data).maybeSingle();
  if (!person?.email) return { status: "error", message: "Add an email address for them first." };
  if (person.user_id) return { status: "ok", message: "They've already signed in." };
  const result = await sendSignInInvite(person.email);
  if (result === "sent") return { status: "ok", message: `Invitation sent to ${person.email}.` };
  if (result === "already") return { status: "ok", message: `They already have a sign-in. They can sign in at ${publicEnv.siteUrl} with ${person.email}.` };
  const why = {
    not_configured: "Invitations aren't switched on yet (see the note on the People page).",
    rate_limited: "The sign-in email limit was reached. Try again in an hour.",
    failed: "The invitation email didn't go out. Try again in a few minutes.",
  } as const;
  return { status: "error", message: why[result] };
}
