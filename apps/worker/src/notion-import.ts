import type { Logger, NotionImportJob } from "@bg/core";
import {
  crawlPropertyDna, createNotionApiAdapter, createNotionStubAdapter, STUB_ROOT_PAGE_ID, toReport, type NotionAdapter,
} from "@bg/integrations/notion";
import { getSetting, isOwner, type Sql } from "./db";

/** Accepts a Notion link or a raw page ID and returns the 32-character ID. */
export function notionPageId(input: string): string | null {
  const m = input.replace(/-/g, "").match(/([0-9a-f]{32})(?![0-9a-f])/i);
  return m ? m[1]!.toLowerCase() : null;
}

async function notionSource(sql: Sql): Promise<{ adapter: NotionAdapter; root: string }> {
  const [conn] = await sql<{ id: string; mode: string; credential_id: string | null }>(
    `select id, mode, credential_id from public.integration_connections where system = 'notion' and archived_at is null limit 1`,
  );
  if (!conn || conn.mode === "stub") return { adapter: createNotionStubAdapter(), root: STUB_ROOT_PAGE_ID };
  if (conn.mode !== "api") throw new Error("The Notion import supports API mode (or stub). Set Notion to API in Settings → Integrations.");
  if (!conn.credential_id) throw new Error("Notion is in API mode but no token is saved. Add it in Settings → Integrations.");
  const [cred] = await sql<{ token: string | null }>(`select app.read_integration_credential($1) as token`, [conn.credential_id]);
  if (!cred?.token) throw new Error("The Notion token could not be read.");
  const rootInput = await getSetting<string>(sql, "notion.properties_root_page_id", "");
  const root = notionPageId(rootInput);
  if (!root) throw new Error("Set the Notion page for Property Management Properties on the Notion import page.");
  return { adapter: createNotionApiAdapter({ token: cred.token }), root };
}

export async function runNotionImport(sql: Sql, log: Logger, job: NotionImportJob) {
  if (!(await isOwner(sql, job.requestedBy))) throw new Error("Only the Owner can run the Notion import.");

  if (job.mode === "apply") {
    const [dry] = await sql<{ id: string; status: string }>(`select id, status from public.import_runs where id = $1 and mode = 'dry_run'`, [job.dryRunId]);
    if (!dry || dry.status !== "ready") throw new Error("Approve a finished dry run first.");
  }

  const [run] = await sql<{ id: string }>(
    `insert into public.import_runs (system, mode, status, requested_by, dry_run_id, approved_by, approved_at)
     values ('notion', $1, 'running', $2, $3, $4, $5) returning id`,
    [job.mode, job.requestedBy, job.dryRunId ?? null, job.mode === "apply" ? job.requestedBy : null, job.mode === "apply" ? new Date().toISOString() : null],
  );
  const runId = run!.id;

  try {
    const { adapter, root } = await notionSource(sql);
    const props = await crawlPropertyDna(adapter, root);
    const existing = new Set(
      (await sql<{ notion_page_id: string }>(`select notion_page_id from public.properties where notion_page_id is not null`)).map((r) => r.notion_page_id),
    );
    const report = toReport(props, existing) as Record<string, unknown>;

    if (job.mode === "apply") {
      const results: unknown[] = [];
      for (const p of props) {
        try {
          const [r] = await sql<{ result: unknown }>(`select app.import_property($1::jsonb) as result`, [
            JSON.stringify({
              notion_page_id: p.notionPageId,
              name: p.name,
              archived: p.archived,
              group: p.group,
              basics: p.basics,
              sections: p.sections,
              codes: p.codes,
              wifi: p.wifi,
            }),
          ]);
          results.push({ name: p.name, ...(r?.result as object) });
        } catch (e) {
          // One property failing doesn't stop the others; nothing partial is saved for it.
          results.push({ name: p.name, status: "failed", error: e instanceof Error ? e.message : "error" });
        }
      }
      report.results = results;
      await sql(`update public.import_runs set approved_by = $2, approved_at = now() where id = $1`, [job.dryRunId, job.requestedBy]);
    }

    await sql(`update public.import_runs set status = $2, report = $3::jsonb where id = $1`, [
      runId, job.mode === "apply" ? "applied" : "ready", JSON.stringify(report),
    ]);
    log.info({ runId, mode: job.mode, properties: props.length }, "notion import finished");
    return { runId };
  } catch (e) {
    await sql(`update public.import_runs set status = 'failed', error = $2 where id = $1`, [runId, e instanceof Error ? e.message : "error"]);
    throw e;
  }
}
