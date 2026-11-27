import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Input } from "@/components/ui";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { approveImport, saveNotionRoot, startDryRun } from "./actions";

interface ReportProperty {
  notion_page_id: string;
  name: string;
  group: string | null;
  archived: boolean;
  action: string;
  basics: string[];
  sections: { title: string; audience: string; fields: number; has_notes: boolean }[];
  codes: { label: string; kind: string; location: string; masked: string }[];
  wifi: boolean;
  skipped: { title: string; reason: string }[];
  warnings: string[];
}
interface Report {
  totals?: { properties: number; new: number; already_imported: number; archived: number; codes: number };
  properties?: ReportProperty[];
  results?: { name: string; status: string; error?: string; codes?: number }[];
}

export default async function NotionImportPage() {
  const supabase = await createSupabaseServerClient();
  const [{ data: conn }, { data: rootSetting }, { data: runs }] = await Promise.all([
    supabase.from("integration_connections").select("mode, credential_id").eq("system", "notion").maybeSingle(),
    supabase.from("settings").select("value").eq("key", "notion.properties_root_page_id").maybeSingle(),
    supabase.from("import_runs").select("id, mode, status, created_at, report, error, dry_run_id").eq("system", "notion").order("created_at", { ascending: false }).limit(10),
  ]);
  const latestDry = (runs ?? []).find((r) => r.mode === "dry_run");
  const applied = (runs ?? []).find((r) => r.mode === "apply" && r.status === "applied");
  const report = (latestDry?.report ?? {}) as Report;

  return (
    <div className="space-y-4">
      <Card title="How this works">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Run a <strong>dry run</strong>. The app reads Notion and shows what it would create. Nothing is saved.</li>
          <li>Check the report below: properties, sections, which codes it found (values hidden) and what it skipped.</li>
          <li>Approve. Each property is created once; running it again never makes duplicates. After that, edit in the app.</li>
        </ol>
        <p className="mt-3 text-sm">
          Notion connection: <Badge>{conn?.mode ?? "stub"}</Badge>{" "}
          {conn?.mode === "stub" || !conn ? "Using fake sample pages. " : null}
          <Link href="/settings/integrations" className="underline">Change in Integrations</Link>
        </p>
      </Card>

      <Card title="Notion page with your properties">
        <ActionForm action={saveNotionRoot}>
          <label className="block text-sm">Link to “Property Management Properties” in Notion
            <Input name="root" defaultValue={typeof rootSetting?.value === "string" ? rootSetting.value : ""} placeholder="https://www.notion.so/…" />
          </label>
        </ActionForm>
      </Card>

      <Card title="Dry run">
        <ActionForm action={startDryRun} submitLabel="Run dry run" testId="dry-run-form"><span /></ActionForm>
        {latestDry ? (
          <div className="mt-4 space-y-3" data-testid="dry-run-report">
            <p className="text-sm">Latest dry run: <Badge tone={latestDry.status === "ready" ? "good" : latestDry.status === "failed" ? "bad" : "neutral"}>{latestDry.status}</Badge> {new Date(latestDry.created_at).toLocaleString()}</p>
            {latestDry.error ? <p className="text-sm text-[var(--danger)]">{latestDry.error}</p> : null}
            {report.totals ? (
              <p className="text-sm">
                {report.totals.properties} properties found · {report.totals.new} new · {report.totals.already_imported} already imported · {report.totals.archived} archived · {report.totals.codes} codes (encrypted on import)
              </p>
            ) : null}
            <ul className="space-y-3">
              {(report.properties ?? []).map((p) => (
                <li key={p.notion_page_id} className="rounded-lg border border-[var(--border)] p-3 text-sm">
                  <p className="font-medium">
                    {p.name} {p.group ? <Badge>{p.group}</Badge> : null} {p.archived ? <Badge tone="warn">Archived</Badge> : null}{" "}
                    <Badge tone={p.action === "create" ? "good" : "neutral"}>{p.action === "create" ? "Will create" : "Already imported"}</Badge>
                  </p>
                  <p className="text-[var(--muted)]">Basics: {p.basics.join(", ") || "none"} · Wifi: {p.wifi ? "yes" : "no"}</p>
                  <p className="text-[var(--muted)]">Sections: {p.sections.map((s) => `${s.title} (${s.fields})`).join(", ")}</p>
                  <p>Codes: {p.codes.length ? p.codes.map((c) => `${c.label} ${c.masked}`).join(" · ") : "none found"}</p>
                  {p.skipped.length ? <p className="text-[var(--muted)]">Skipped: {p.skipped.map((s) => s.title).join(", ")} (stay in Notion)</p> : null}
                  {p.warnings.length ? <ul className="mt-1 list-disc pl-5 text-amber-700 dark:text-amber-400">{p.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul> : null}
                </li>
              ))}
            </ul>
            {latestDry.status === "ready" && !applied ? (
              <ActionForm action={approveImport} submitLabel="Approve and import" testId="approve-import-form">
                <input type="hidden" name="dry_run_id" value={latestDry.id} />
                <Input name="confirm" placeholder="Type IMPORT" className="max-w-48" aria-label="Type IMPORT to confirm" />
              </ActionForm>
            ) : null}
          </div>
        ) : null}
      </Card>

      {applied ? (
        <Card title="Import results">
          <ul className="space-y-1 text-sm" data-testid="import-results">
            {((applied.report as Report).results ?? []).map((r, i) => (
              <li key={i}>{r.name}: <Badge tone={r.status === "created" ? "good" : r.status === "failed" ? "bad" : "neutral"}>{r.status}</Badge> {r.error ?? ""}{r.codes ? ` · ${r.codes} codes encrypted` : ""}</li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
