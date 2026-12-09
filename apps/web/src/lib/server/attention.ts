import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@bg/db";
import type { Access } from "@/lib/access";
import { homePath } from "./decisions";

/** Open decisions this person should act on. Each entry links to the decision's home page. */
export async function attentionItems(supabase: SupabaseClient<Database>, access: Access) {
  let q = supabase.from("decisions").select("id, title, urgency, due_at, home_entity_type, home_entity_id, assigned_person").eq("status", "open")
    .order("due_at", { ascending: true }).limit(50);
  if (!access.is_owner) q = q.eq("assigned_person", access.person_id);
  const { data } = await q;
  return (data ?? []).map((d) => ({ id: d.id, title: d.title, urgency: d.urgency, dueAt: d.due_at, href: homePath(d.home_entity_type, d.home_entity_id, d.id) }));
}
