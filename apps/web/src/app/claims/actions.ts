"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assertNoAccessCodes } from "@bg/core";
import type { FormState } from "@/components/action-form";
import { requireManager } from "@/lib/access";
import { requestDecision } from "@/lib/server/decisions";
import { saveAttachment } from "@/lib/server/uploads";
import { getSettingValue } from "@/lib/server/workforce";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const g = (f: FormData, k: string) => (f.get(k) ?? "") as string;
const optDate = z.union([z.iso.date(), z.literal("")]).transform((v) => v || null);
const PLATFORMS = ["waivo", "airbnb", "vrbo", "other"] as const;

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const ClaimFields = z.object({
  property_id: z.uuid(),
  reservation_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  platform: z.enum(PLATFORMS),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000),
  amount: z.coerce.number().min(0).max(1000000),
  incident_date: optDate,
  checkout_date: optDate,
});

export async function createClaim(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = ClaimFields.safeParse({ property_id: g(f, "property_id"), reservation_id: g(f, "reservation_id"), platform: g(f, "platform"),
    title: g(f, "title"), description: g(f, "description"), amount: g(f, "amount") || "0", incident_date: g(f, "incident_date"), checkout_date: g(f, "checkout_date") });
  if (!p.success) return { status: "error", message: "Pick the property and platform, and give the claim a title." };
  try { assertNoAccessCodes({ title: p.data.title, description: p.data.description }); } catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Remove the code." }; }
  const supabase = await createSupabaseServerClient();
  let checkout = p.data.checkout_date;
  if (p.data.reservation_id) {
    const { data: r } = await supabase.from("reservations").select("check_out, property_id").eq("id", p.data.reservation_id).maybeSingle();
    if (!r || r.property_id !== p.data.property_id) return { status: "error", message: "That stay isn't at this property." };
    checkout = checkout ?? r.check_out;
  }
  const days = await getSettingValue<Record<string, number>>(supabase, "claims.deadline_days", { airbnb: 14, waivo: 14, vrbo: 14, other: 30 });
  const deadline = checkout ? addDays(checkout, Number(days[p.data.platform] ?? 14)) : null;
  const { data, error } = await supabase.from("claims").insert({ ...p.data, amount: Math.round(p.data.amount * 100) / 100, checkout_date: checkout, deadline_on: deadline })
    .select("id").single();
  if (error || !data) return { status: "error", message: "Could not create the claim. Managers of this property only." };
  revalidatePath("/claims");
  redirect(`/claims/${data.id}`);
}

const Edit = ClaimFields.omit({ property_id: true, reservation_id: true }).extend({ id: z.uuid() });
export async function updateClaim(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = Edit.safeParse({ id: g(f, "id"), platform: g(f, "platform"), title: g(f, "title"), description: g(f, "description"),
    amount: g(f, "amount") || "0", incident_date: g(f, "incident_date"), checkout_date: g(f, "checkout_date") });
  if (!p.success) return { status: "error", message: "Check the title and amount." };
  try { assertNoAccessCodes({ title: p.data.title, description: p.data.description }); } catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Remove the code." }; }
  const supabase = await createSupabaseServerClient();
  const days = await getSettingValue<Record<string, number>>(supabase, "claims.deadline_days", { airbnb: 14, waivo: 14, vrbo: 14, other: 30 });
  const { id, ...row } = p.data;
  const { data, error } = await supabase.from("claims").update({
    ...row, amount: Math.round(row.amount * 100) / 100,
    deadline_on: row.checkout_date ? addDays(row.checkout_date, Number(days[row.platform] ?? 14)) : null,
  }).eq("id", id).select("id");
  if (error || !data?.length) return { status: "error", message: "This claim can't be edited any more (it was approved), or you don't manage this property." };
  revalidatePath(`/claims/${id}`);
  return { status: "ok", message: "Saved." };
}

export async function addClaimEvidence(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const id = z.uuid().safeParse(g(f, "id"));
  if (!id.success) return { status: "error", message: "Unknown claim." };
  const supabase = await createSupabaseServerClient();
  const { data: c } = await supabase.from("claims").select("id, property_id, status").eq("id", id.data).maybeSingle();
  if (!c) return { status: "error", message: "Unknown claim." };
  const note = g(f, "note").trim().slice(0, 2000);
  try { assertNoAccessCodes(note); } catch (e) { return { status: "error", message: e instanceof Error ? e.message : "Remove the code." }; }
  const picked = f.getAll("attachment_ids").map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x));
  const file = f.get("file") as File | null;
  const rows: { claim_id: string; attachment_id: string | null; kind: string; note: string }[] = picked.map((a) => ({ claim_id: c.id, attachment_id: a, kind: "photo", note: "" }));
  try {
    if (file && file.size > 0) {
      const att = await saveAttachment(supabase, { file, propertyId: c.property_id, entityType: "claim", entityId: c.id });
      rows.push({ claim_id: c.id, attachment_id: att, kind: file.type === "application/pdf" ? "receipt" : "photo", note });
    } else if (note) rows.push({ claim_id: c.id, attachment_id: null, kind: "note", note });
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "Upload failed." };
  }
  if (rows.length === 0) return { status: "error", message: "Pick photos, add a file or write a note." };
  for (const row of rows) {
    const { error } = await supabase.from("claim_evidence").insert(row);
    if (error && error.code !== "23505") return { status: "error", message: "Evidence can only be added before the claim is approved." };
  }
  revalidatePath(`/claims/${c.id}`);
  return { status: "ok", message: `Added ${rows.length} ${rows.length === 1 ? "item" : "items"}.` };
}

/** Ask for approval: a decision on the claim page, routed to the Owner. */
export async function sendForApproval(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const id = z.uuid().safeParse(g(f, "id"));
  if (!id.success) return { status: "error", message: "Unknown claim." };
  const supabase = await createSupabaseServerClient();
  const { data: c } = await supabase.from("claims").select("id, property_id, title, platform, amount, deadline_on, status, properties(name)").eq("id", id.data).single();
  if (!c || !["draft", "ready"].includes(c.status)) return { status: "error", message: "This claim isn't waiting for approval." };
  if (Number(c.amount) <= 0) return { status: "error", message: "Add the claim amount first." };
  const { count } = await supabase.from("claim_evidence").select("id", { count: "exact", head: true }).eq("claim_id", c.id).is("archived_at", null);
  if (!count) return { status: "error", message: "Add at least one piece of evidence first." };
  await supabase.from("claims").update({ status: "ready" }).eq("id", c.id);
  const prop = Array.isArray(c.properties) ? c.properties[0] : c.properties;
  await requestDecision(supabase, {
    kind: "claim_approval",
    title: `Approve ${c.platform} claim: ${c.title} (${Number(c.amount).toLocaleString("en-US", { style: "currency", currency: "USD" })})`,
    context: `${prop?.name ?? ""}. ${count} pieces of evidence.${c.deadline_on ? ` File by ${c.deadline_on}.` : ""}`,
    recommendation: "Check the evidence and amount. Approving lets the team file it with the platform; nothing is filed automatically.",
    options: [{ id: "approve", label: "Approve claim", type: "approve" }, { id: "changes", label: "Needs changes", type: "reject" }],
    homeEntityType: "claim", homeEntityId: c.id, propertyId: c.property_id, urgency: "high",
    dueAt: c.deadline_on ? new Date(Math.max(Date.now() + 4 * 3600_000, Date.parse(`${c.deadline_on}T12:00:00Z`) - 2 * 86400_000)) : undefined,
    dedupeKey: `claim_approval:${c.id}`,
  });
  revalidatePath(`/claims/${c.id}`);
  return { status: "ok", message: "Sent for approval." };
}

export async function recordClaimOutcome(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = z.object({
    id: z.uuid(), status: z.enum(["filed", "paid", "denied", "closed"]),
    external_ref: z.string().trim().max(120), outcome_amount: z.union([z.coerce.number().min(0).max(1000000), z.literal("")]).transform((v) => (v === "" ? null : v)),
  }).safeParse({ id: g(f, "id"), status: g(f, "status"), external_ref: g(f, "external_ref"), outcome_amount: g(f, "outcome_amount") });
  if (!p.success) return { status: "error", message: "Check the fields." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_claim_outcome", { p_claim: p.data.id, p_status: p.data.status, p_external_ref: p.data.external_ref, p_outcome_amount: p.data.outcome_amount ?? undefined });
  if (error) return { status: "error", message: error.message };
  revalidatePath(`/claims/${p.data.id}`);
  revalidatePath("/claims");
  return { status: "ok", message: "Recorded." };
}
