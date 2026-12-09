import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@bg/db";
import { queueAlert } from "./alerts";
import { assignJob } from "./scheduling";
import { approvePeriodNow } from "./workforce";

type Db = SupabaseClient<Database>;

export interface DecisionOption {
  id: string;
  label: string;
  /** approve | reject | edit | reassign | typed_answer | custom */
  type?: string;
}

export interface NewDecision {
  kind: string;
  title: string;
  context: string;
  recommendation: string;
  options: DecisionOption[];
  homeEntityType: string;
  homeEntityId: string;
  propertyId: string;
  urgency?: "low" | "normal" | "high" | "urgent";
  dueAt?: Date;
  dedupeKey?: string;
  linked?: { type: string; id: string; label?: string }[];
}

/** Create a decision on its home record and alert whoever it is routed to. */
export async function requestDecision(supabase: Db, d: NewDecision): Promise<string> {
  const { data, error } = await supabase.rpc("request_decision", {
    p_kind: d.kind,
    p_title: d.title,
    p_context: d.context,
    p_recommendation: d.recommendation,
    p_options: d.options as unknown as Json,
    p_home_entity_type: d.homeEntityType,
    p_home_entity_id: d.homeEntityId,
    p_property: d.propertyId,
    p_urgency: d.urgency ?? "normal",
    p_due_at: d.dueAt?.toISOString(),
    p_linked: (d.linked ?? []) as unknown as Json,
    p_dedupe_key: d.dedupeKey,
  });
  if (error || !data) throw new Error("Could not create the decision.");
  const { data: row } = await supabase.from("decisions").select("assigned_person").eq("id", data).maybeSingle();
  if (row?.assigned_person) {
    await queueAlert({
      personId: row.assigned_person,
      alertType: "decision_new",
      title: `Decision needed: ${d.title.slice(0, 80)}`,
      linkPath: homePath(d.homeEntityType, d.homeEntityId, data),
      decisionId: data,
      urgent: d.urgency === "urgent",
    });
  }
  return data;
}

/** Where each kind of record lives in the app (the decision's "home"). */
export function homePath(type: string, id: string | null, decisionId?: string): string {
  const anchor = decisionId ? `#decision-${decisionId}` : "";
  switch (type) {
    case "job": return `/jobs/${id}${anchor}`;
    case "property": return `/properties/${id}${anchor}`;
    case "person": return `/people/${id}${anchor}`;
    case "integration": return `/settings/integrations${anchor}`;
    case "coverage_day": return `/workforce/gap/${id}${anchor}`;
    case "pay_period": return `/workforce/payroll/${id}${anchor}`;
    case "property_supplies": return `/properties/${id}/supplies${anchor}`;
    case "hotel_board": return `/hotels/${id}${anchor}`;
    case "hotel_assign": return `/hotels/${id}/assign${anchor}`;
    case "item": return `/tickets/${id}${anchor}`;
    case "claim": return `/claims/${id}${anchor}`;
    default: return `/decisions/${decisionId ?? id}`;
  }
}

/**
 * Answer a decision, then carry it out. What "carry out" means depends on the
 * kind. The result is recorded on the decision.
 */
export async function answerAndExecute(supabase: Db, decisionId: string, answer: { option: string; text?: string }) {
  const { data: d, error } = await supabase.rpc("answer_decision", { p_decision: decisionId, p_answer: answer as unknown as Json });
  if (error || !d) throw new Error(error?.code === "42501" ? "You can't answer this decision." : error?.message ?? "Could not answer.");
  let ok = true;
  let result: Record<string, unknown> = { option: answer.option };
  try {
    result = { ...result, ...(await execute(supabase, d, answer)) };
  } catch (e) {
    ok = false;
    result.error = e instanceof Error ? e.message : "failed";
  }
  await supabase.rpc("record_decision_execution", { p_decision: decisionId, p_ok: ok, p_result: result as unknown as Json });
  return { ok, result };
}

async function execute(
  supabase: Db,
  d: Database["public"]["Tables"]["decisions"]["Row"],
  answer: { option: string; text?: string },
): Promise<Record<string, unknown>> {
  const jobId = d.home_entity_type === "job" ? d.home_entity_id : null;
  switch (d.kind) {
    case "schedule_conflict": {
      if (!jobId) return {};
      if (answer.option === "keep") return { kept: true };
      if (answer.option === "unassign") {
        const { error } = await supabase.from("jobs").update({ assignee_person_id: null, status: "unassigned" }).eq("id", jobId);
        if (error) throw new Error("Could not unassign the job.");
        return { unassigned: true };
      }
      if (answer.option.startsWith("reassign:")) {
        const personId = answer.option.slice("reassign:".length);
        const res = await assignJob(supabase, jobId, personId, { force: true, raiseDecision: false });
        return { reassignedTo: personId, conflicts: res.conflicts.length };
      }
      return {};
    }
    case "job_assignment": {
      if (!jobId || answer.option !== "approve") return { approved: false };
      // The proposed person is recorded in the decision's linked records.
      const personId = ((d.linked as { type: string; id: string }[]) ?? []).find((l) => l.type === "person")?.id;
      if (!personId) throw new Error("No person on this assignment request.");
      const res = await assignJob(supabase, jobId, personId, { force: true, raiseDecision: true });
      return { assignedTo: personId, conflicts: res.conflicts.length };
    }
    case "coverage_gap": {
      if (answer.option !== "hiring") return { recorded: answer.option };
      const { data: day } = await supabase.from("coverage_days").select("property_group_id, skills, day").eq("id", d.home_entity_id ?? "").maybeSingle();
      if (!day) throw new Error("Coverage day not found.");
      const skills = (day.skills as { skill: string; gapMinutes: number }[]) ?? [];
      const skill = [...skills].sort((a, b) => b.gapMinutes - a.gapMinutes)[0]?.skill ?? "general";
      const { error } = await supabase.from("hiring_needs").insert({
        property_group_id: day.property_group_id, skill, source: "decision", reason: `Flagged from a coverage gap: ${d.title}`.slice(0, 500),
      });
      if (error && error.code !== "23505") throw new Error("Could not record the hiring need.");
      return { hiringNeed: true, skill };
    }
    case "supply_order": {
      if (answer.option !== "approve") return { approved: false };
      const orderId = ((d.linked as { type: string; id: string }[]) ?? []).find((l) => l.type === "supply_order")?.id;
      if (!orderId) throw new Error("No order on this decision.");
      const { error } = await supabase.rpc("set_supply_order_status", { p_order: orderId, p_status: "approved" });
      if (error) throw new Error(error.message);
      return { approved: true, orderId };
    }
    case "hk_overload": {
      if (answer.option !== "unassign_last") return { kept: true };
      const personId = ((d.linked as { type: string; id: string }[]) ?? []).find((l) => l.type === "person")?.id;
      if (!personId || !d.home_entity_id) throw new Error("No attendant on this decision.");
      const { data: last } = await supabase.from("jobs").select("id").eq("property_id", d.home_entity_id).eq("assignee_person_id", personId)
        .in("status", ["scheduled", "accepted"]).in("kind", ["hk_room", "inspection"]).order("updated_at", { ascending: false }).limit(1).maybeSingle();
      if (!last) return { unassigned: false };
      await supabase.from("jobs").update({ assignee_person_id: null, status: "unassigned" }).eq("id", last.id);
      return { unassigned: last.id };
    }
    case "pms_room_status": {
      if (answer.option !== "approve") return { sent: false };
      const unitId = ((d.linked as { type: string; id: string }[]) ?? []).find((l) => l.type === "unit")?.id;
      if (!unitId) throw new Error("No room on this decision.");
      const { data: writeId, error } = await supabase.rpc("queue_room_status_write", { p_unit: unitId, p_decision: d.id });
      if (error || !writeId) throw new Error(error?.message ?? "Could not queue the write.");
      const { getQueue, QUEUES } = await import("./queue");
      await (await getQueue()).send(QUEUES.pmsWrite, { writeId });
      return { queued: true, writeId };
    }
    case "claim_approval": {
      if (answer.option !== "approve" || !d.home_entity_id) return { approved: false };
      const { error } = await supabase.rpc("approve_claim", { p_claim: d.home_entity_id });
      if (error) throw new Error(error.message);
      return { approved: true };
    }
    case "payroll_exceptions": {
      if (answer.option !== "approve" || !d.home_entity_id) return { approved: false };
      return approvePeriodNow(supabase, d.home_entity_id);
    }
    default:
      return {};
  }
}
