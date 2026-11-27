import { AppShell } from "@/components/app-shell";
import { Card, Select, Button } from "@/components/ui";
import { requireOwner } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ table?: string }> }) {
  const access = await requireOwner();
  const { table } = await searchParams;
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("audit_log")
    .select("id, occurred_at, actor_person_id, agent_run_id, table_name, record_id, action, before, after")
    .order("occurred_at", { ascending: false })
    .limit(100);
  if (table) query = query.eq("table_name", table);
  const { data: rows } = await query;
  const { data: people } = await supabase.from("people").select("id, full_name");
  const names = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  const tables = ["people", "memberships", "properties", "property_access_info", "integration_connections", "integration_credentials", "feature_flags", "settings", "user_preferences"];

  return (
    <AppShell access={access}>
      <h1 className="mb-4 text-2xl font-semibold">Audit log</h1>
      <form className="mb-4 flex gap-2">
        <Select name="table" defaultValue={table ?? ""} aria-label="Filter by table">
          <option value="">All records</option>
          {tables.map((t) => <option key={t} value={t}>{t}</option>)}
        </Select>
        <Button type="submit" variant="secondary">Filter</Button>
      </form>
      <Card>
        <ul className="divide-y divide-[var(--border)] text-sm" data-testid="audit-rows">
          {(rows ?? []).map((r) => (
            <li key={r.id} className="py-2">
              <p>
                <strong>{r.action}</strong> {r.table_name} · {new Date(r.occurred_at).toLocaleString()} ·{" "}
                {r.actor_person_id ? names.get(r.actor_person_id) ?? "Unknown person" : r.agent_run_id ? `Agent run ${r.agent_run_id}` : "System"}
              </p>
              <details className="text-xs text-[var(--muted)]">
                <summary>Before / after</summary>
                <pre className="overflow-x-auto">{JSON.stringify({ before: r.before, after: r.after }, null, 2)}</pre>
              </details>
            </li>
          ))}
        </ul>
      </Card>
    </AppShell>
  );
}
