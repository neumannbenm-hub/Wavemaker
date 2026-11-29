import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@bg/db";
import type { DecisionView } from "@/components/decision-card";
import type { Access } from "@/lib/access";

type Db = SupabaseClient<Database>;

/** Decisions for one home record, newest open first, ready for <DecisionCard>. */
export async function decisionsFor(supabase: Db, access: Access, homeType: string, homeId: string): Promise<DecisionView[]> {
  const { data } = await supabase
    .from("decisions")
    .select("*")
    .eq("home_entity_type", homeType)
    .eq("home_entity_id", homeId)
    .neq("status", "cancelled")
    .order("status")
    .order("created_at", { ascending: false });
  return toViews(supabase, access, data ?? []);
}

/** Specific decisions by id (e.g. coverage gaps shown on the schedule). */
export async function decisionsByIds(supabase: Db, access: Access, ids: string[]): Promise<DecisionView[]> {
  if (ids.length === 0) return [];
  const { data } = await supabase.from("decisions").select("*").in("id", ids).neq("status", "cancelled")
    .order("status").order("created_at", { ascending: false });
  return toViews(supabase, access, data ?? []);
}

async function toViews(supabase: Db, access: Access, data: Database["public"]["Tables"]["decisions"]["Row"][]): Promise<DecisionView[]> {
  const ids = [...new Set((data ?? []).map((d) => d.answered_by).filter(Boolean) as string[])];
  const { data: people } = ids.length ? await supabase.from("people").select("id, full_name").in("id", ids) : { data: [] };
  const names = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  return (data ?? []).map((d) => ({
    id: d.id, title: d.title, context: d.context, recommendation: d.recommendation,
    options: (d.options as unknown as DecisionView["options"]) ?? [],
    status: d.status, urgency: d.urgency, dueAt: d.due_at,
    answer: d.answer as DecisionView["answer"], answeredBy: d.answered_by ? names.get(d.answered_by) ?? null : null,
    answeredAt: d.answered_at, executionResult: d.execution_result as DecisionView["executionResult"],
    canAnswer: access.is_owner || d.assigned_person === access.person_id,
    linked: (d.linked as unknown as DecisionView["linked"]) ?? [],
  }));
}
