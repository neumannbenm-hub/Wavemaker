"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertNoAccessCodes, zonedTimeToUtc } from "@bg/core";
import type { FormState } from "@/components/action-form";
import { requireManager, requireOwner } from "@/lib/access";
import { getQueue, isQueueConfigured, QUEUES } from "@/lib/server/queue";
import { approvePeriodNow } from "@/lib/server/workforce";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const KINDS = ["turnover", "inspection", "maintenance", "winterization", "seasonal", "hk_room", "other"] as const;
const optUuid = z.union([z.uuid(), z.literal("")]).transform((v) => v || null);
const optText = (max: number) => z.string().max(max).transform((v) => v.trim() || null);
const optDate = z.union([z.iso.date(), z.literal("")]).transform((v) => v || null);
const fd = (f: FormData, k: string) => (f.get(k) ?? "") as string;

/** Ask the worker to recalculate the forecast and coverage now. */
export async function recalculate(): Promise<FormState> {
  await requireManager();
  if (!isQueueConfigured()) return { status: "error", message: "The background worker isn't configured." };
  const boss = await getQueue();
  await boss.send(QUEUES.workforceSweep, { requestedAt: new Date().toISOString() }, { singletonKey: "workforce", singletonSeconds: 30 });
  return { status: "ok", message: "Recalculating. Refresh in a few seconds." };
}

// ----------------------------------------------------------------- standards
const Standard = z.object({
  id: optUuid,
  property_id: optUuid,
  job_kind: z.enum(KINDS),
  room_type: optText(80),
  clean_type: z.union([z.enum(["departure", "stayover"]), z.literal("")]).transform((v) => v || null),
  minutes: z.coerce.number().int().min(1).max(1440),
  notes: z.string().max(300),
});

export async function saveStandard(_p: FormState, f: FormData): Promise<FormState> {
  await requireOwner();
  const p = Standard.safeParse({
    id: fd(f, "id"), property_id: fd(f, "property_id"), job_kind: fd(f, "job_kind"), room_type: fd(f, "room_type"),
    clean_type: fd(f, "clean_type"), minutes: fd(f, "minutes"), notes: fd(f, "notes"),
  });
  if (!p.success) return { status: "error", message: "Check the job type and minutes (1–1440)." };
  try { assertNoAccessCodes(p.data.notes); } catch { return { status: "error", message: "Notes can't contain access codes." }; }
  const supabase = await createSupabaseServerClient();
  const { id, ...row } = p.data;
  const { error } = id
    ? await supabase.from("labor_standards").update(row).eq("id", id)
    : await supabase.from("labor_standards").insert(row);
  if (error) return { status: "error", message: error.code === "23505" ? "A standard for that combination already exists; edit it instead." : "Could not save." };
  revalidatePath("/workforce/standards");
  return { status: "ok", message: "Saved. The forecast updates on the next recalculation." };
}

// ----------------------------------------------------------------- pay rates
const Rate = z.object({
  person_id: optUuid,
  property_id: optUuid,
  category_id: optUuid,
  basis: z.enum(["hourly", "per_job"]),
  amount: z.coerce.number().min(0).max(100000),
  effective_from: optDate,
  effective_to: optDate,
  notes: z.string().max(300),
});

export async function savePayRate(_p: FormState, f: FormData): Promise<FormState> {
  await requireOwner();
  const p = Rate.safeParse({
    person_id: fd(f, "person_id"), property_id: fd(f, "property_id"), category_id: fd(f, "category_id"), basis: fd(f, "basis"),
    amount: fd(f, "amount"), effective_from: fd(f, "effective_from"), effective_to: fd(f, "effective_to"), notes: fd(f, "notes"),
  });
  if (!p.success) return { status: "error", message: "Check the amount and dates." };
  try { assertNoAccessCodes(p.data.notes); } catch { return { status: "error", message: "Notes can't contain access codes." }; }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("pay_rates").insert({ ...p.data, amount: Math.round(p.data.amount * 100) / 100 });
  if (error) return { status: "error", message: "Could not save the rate." };
  revalidatePath("/workforce/pay-rates");
  return { status: "ok", message: "Rate added." };
}

/** Rates are never deleted: retiring one archives it and keeps it in history. */
export async function archiveRow(f: FormData) {
  const access = await requireOwner();
  const table = fd(f, "table");
  const id = z.uuid().safeParse(fd(f, "id"));
  if (!id.success || !["pay_rates", "labor_standards"].includes(table)) return;
  const supabase = await createSupabaseServerClient();
  await supabase.from(table as "pay_rates").update({ archived_at: new Date().toISOString(), archived_by: access.person_id }).eq("id", id.data);
  revalidatePath(table === "pay_rates" ? "/workforce/pay-rates" : "/workforce/standards");
}

// ----------------------------------------------------------------- payroll
const Period = z.object({ starts_on: z.iso.date(), ends_on: z.iso.date() }).refine((v) => v.ends_on >= v.starts_on);

export async function createPayPeriod(_p: FormState, f: FormData): Promise<FormState> {
  await requireOwner();
  const p = Period.safeParse({ starts_on: fd(f, "starts_on"), ends_on: fd(f, "ends_on") });
  if (!p.success) return { status: "error", message: "Pick a start date and an end date on or after it." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("pay_periods").insert(p.data);
  if (error) return { status: "error", message: error.code === "23505" ? "That pay period already exists." : "Could not create the pay period." };
  revalidatePath("/workforce/payroll");
  return { status: "ok", message: "Pay period created." };
}

export async function approvePayPeriod(_p: FormState, f: FormData): Promise<FormState> {
  await requireOwner();
  const id = z.uuid().safeParse(fd(f, "period_id"));
  if (!id.success) return { status: "error", message: "Unknown pay period." };
  try {
    await approvePeriodNow(await createSupabaseServerClient(), id.data);
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "Could not approve." };
  }
  revalidatePath(`/workforce/payroll/${id.data}`);
  revalidatePath("/workforce/payroll");
  return { status: "ok", message: "Approved. Hours and pay are now frozen for this period." };
}

// ----------------------------------------------------------------- hiring
export async function setHiringStatus(f: FormData) {
  const access = await requireOwner();
  const id = z.uuid().safeParse(fd(f, "id"));
  const status = z.enum(["accepted", "dismissed"]).safeParse(fd(f, "status"));
  if (!id.success || !status.success) return;
  const supabase = await createSupabaseServerClient();
  await supabase.from("hiring_needs").update({
    status: status.data, decided_at: new Date().toISOString(), decided_by: access.person_id,
  }).eq("id", id.data);
  revalidatePath("/workforce/hiring");
}

// ----------------------------------------------------------------- time clocks
const BillRateInput = z.object({
  category_id: z.uuid(), property_id: optUuid,
  hourly_rate: z.coerce.number().min(0).max(10000),
});

/** A charge rate per category (optionally for one property). Replaces the current one for the same pair. */
export async function saveBillRate(_p: FormState, f: FormData): Promise<FormState> {
  const access = await requireOwner();
  const p = BillRateInput.safeParse({ category_id: fd(f, "category_id"), property_id: fd(f, "property_id"), hourly_rate: fd(f, "hourly_rate") });
  if (!p.success) return { status: "error", message: "Pick a category and enter an hourly rate." };
  const supabase = await createSupabaseServerClient();
  let old = supabase.from("bill_rates").update({ archived_at: new Date().toISOString(), archived_by: access.person_id })
    .eq("category_id", p.data.category_id).is("archived_at", null);
  old = p.data.property_id ? old.eq("property_id", p.data.property_id) : old.is("property_id", null);
  await old;
  const { error } = await supabase.from("bill_rates").insert({ ...p.data, hourly_rate: Math.round(p.data.hourly_rate * 100) / 100 });
  if (error) return { status: "error", message: "Could not save the rate." };
  revalidatePath("/workforce/timeclock");
  return { status: "ok", message: "Charge rate saved." };
}

export async function archiveBillRate(f: FormData) {
  const access = await requireOwner();
  const id = z.uuid().safeParse(fd(f, "id"));
  if (!id.success) return;
  const supabase = await createSupabaseServerClient();
  await supabase.from("bill_rates").update({ archived_at: new Date().toISOString(), archived_by: access.person_id }).eq("id", id.data);
  revalidatePath("/workforce/timeclock");
}

export async function saveRounding(_p: FormState, f: FormData): Promise<FormState> {
  await requireOwner();
  const p = z.coerce.number().int().min(1).max(60).safeParse(fd(f, "round_up_minutes"));
  if (!p.success) return { status: "error", message: "Enter 1 to 60 minutes." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("settings").update({ value: p.data }).eq("key", "timeclock.round_up_minutes");
  if (error) return { status: "error", message: "Could not save." };
  revalidatePath("/workforce/timeclock");
  return { status: "ok", message: "Saved." };
}

const Fix = z.object({
  kind: z.enum(["shift", "entry"]), id: z.uuid(),
  day: z.iso.date(), started: z.string().regex(/^\d{2}:\d{2}$/), ended: z.union([z.string().regex(/^\d{2}:\d{2}$/), z.literal("")]),
  ended_day: z.union([z.iso.date(), z.literal("")]), reason: z.string().trim().min(3).max(300), tz: z.string().min(3).max(60),
});

/** A manager corrects a time (forgotten clock-out, timer left running). The database checks who and logs it. */
export async function fixClockTime(_p: FormState, f: FormData): Promise<FormState> {
  await requireManager();
  const p = Fix.safeParse({ kind: fd(f, "kind"), id: fd(f, "id"), day: fd(f, "day"), started: fd(f, "started"), ended: fd(f, "ended"),
    ended_day: fd(f, "ended_day"), reason: fd(f, "reason"), tz: fd(f, "tz") });
  if (!p.success) return { status: "error", message: "Enter the times and say why they changed." };
  try { assertNoAccessCodes(p.data.reason); } catch { return { status: "error", message: "The reason can't contain an access code." }; }
  const started = zonedTimeToUtc(p.data.day, p.data.started, p.data.tz);
  let ended: Date | null = p.data.ended ? zonedTimeToUtc(p.data.ended_day || p.data.day, p.data.ended, p.data.tz) : null;
  if (ended && ended < started && !p.data.ended_day) ended = new Date(ended.getTime() + 86_400_000); // ended after midnight
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("fix_clock_time", { p_kind: p.data.kind, p_id: p.data.id, p_started: started.toISOString(), p_ended: (ended ? ended.toISOString() : null) as unknown as string, p_reason: p.data.reason });
  if (error) return { status: "error", message: ["22023", "42501"].includes(error.code) ? error.message : "Could not save the change." };
  revalidatePath("/workforce/timeclock");
  return { status: "ok", message: "Time corrected." };
}
