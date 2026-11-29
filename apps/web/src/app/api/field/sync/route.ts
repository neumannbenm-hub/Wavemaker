import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { assertNoAccessCodes } from "@bg/core";
import { getAccess } from "@/lib/access";
import { publicEnv } from "@/lib/public-env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Receives the staff app's queued actions (made online or offline) and applies them
 * in order. Each action id is applied once: a resend gets the first answer back.
 * Refusals that won't change on retry are returned as conflicts to show the person.
 */
const Op = z.object({
  id: z.string().min(10).max(80),
  jobId: z.uuid(),
  type: z.enum(["start", "pause", "finish", "check", "problem", "lost"]),
  at: z.iso.datetime(),
  payload: z.record(z.string(), z.unknown()),
});
const Body = z.object({ ops: z.array(Op).max(200) });
const PERMANENT = new Set(["42501", "P0001", "P0002", "P0007", "22023", "23514", "AC001"]);

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(publicEnv.siteUrl).origin) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const access = await getAccess();
  if (!access || (access.mfa_required && !access.mfa_ok)) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const supabase = await createSupabaseServerClient();
  const results: { id: string; ok: boolean; retry?: boolean; message?: string }[] = [];

  for (const op of parsed.data.ops) {
    const { data: seen } = await supabase.from("field_sync_ops").select("ok, message").eq("op_id", op.id).maybeSingle();
    if (seen) { results.push({ id: op.id, ok: seen.ok, message: seen.message }); continue; }
    let error: { code?: string; message: string } | null = null;
    try {
      const p = op.payload;
      if (op.type === "start") ({ error } = await supabase.rpc("hk_start", { p_job: op.jobId, p_at: op.at }));
      else if (op.type === "pause") ({ error } = await supabase.rpc("hk_pause", { p_job: op.jobId, p_at: op.at }));
      else if (op.type === "finish") ({ error } = await supabase.rpc("hk_finish", { p_job: op.jobId, p_at: op.at }));
      else if (op.type === "check") {
        const item = z.object({ runItemId: z.uuid(), checked: z.boolean(), value: z.enum(["pass", "fail"]).optional() }).parse(p);
        ({ error } = await supabase.rpc("set_checklist_item", { p_run_item: item.runItemId, p_checked: item.checked, p_value: item.value }));
      } else if (op.type === "problem") {
        const pr = z.object({ title: z.string().trim().min(1).max(200), body: z.string().max(2000), urgent: z.boolean() }).parse(p);
        assertNoAccessCodes({ title: pr.title, body: pr.body });
        ({ error } = await supabase.rpc("report_problem", { p_job: op.jobId, p_title: pr.title, p_body: pr.body, p_urgent: pr.urgent }));
      } else if (op.type === "lost") {
        const lf = z.object({ description: z.string().trim().min(1).max(500), storage: z.string().trim().max(120) }).parse(p);
        assertNoAccessCodes({ description: lf.description, storage: lf.storage });
        const { data: job } = await supabase.from("jobs").select("property_id, unit_id").eq("id", op.jobId).maybeSingle();
        if (!job) error = { code: "P0002", message: "That room task no longer exists." };
        else ({ error } = await supabase.from("lost_found_items").insert({
          property_id: job.property_id, unit_id: job.unit_id, job_id: op.jobId, description: lf.description, storage_spot: lf.storage || null, found_at: op.at,
        }));
      }
    } catch (e) {
      error = { code: "22023", message: e instanceof Error ? e.message : "Not valid." };
    }
    if (error && !PERMANENT.has(error.code ?? "") && error.code !== "42501") {
      results.push({ id: op.id, ok: false, retry: true });
      continue;
    }
    const message = error ? friendly(error) : "";
    await supabase.from("field_sync_ops").insert({ op_id: op.id, person_id: access.person_id, op_type: op.type, job_id: op.jobId, ok: !error, message });
    results.push({ id: op.id, ok: !error, message });
  }
  return NextResponse.json({ results });
}

function friendly(e: { code?: string; message: string }) {
  if (e.code === "42501") return e.message.includes("isn't assigned") ? "This room was given to someone else, so this wasn't saved." : e.message;
  return e.message;
}
