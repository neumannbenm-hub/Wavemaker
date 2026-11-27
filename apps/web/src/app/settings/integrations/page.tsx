import { Badge, Button, Card, Select } from "@/components/ui";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { setConnectionMode, setWritesEnabled } from "../actions";
import { CredentialForm } from "./credential-form";
import { ConnectionHealth } from "./health";

const SYSTEM_LABELS: Record<string, string> = {
  ownerrez: "OwnerRez", cloudbeds: "Cloudbeds", mews: "Mews", turno: "Turno", gmail: "Gmail",
  notion: "Notion", waivo: "Waivo", indeed: "Indeed", payroll: "Payroll / QuickBooks",
};

const HEALTH_TONE = { healthy: "good", degraded: "warn", failing: "bad", needs_login: "warn", not_configured: "neutral" } as const;

export default async function IntegrationsPage() {
  const supabase = await createSupabaseServerClient();
  const { data: connections } = await supabase
    .from("integration_connections")
    .select("id, system, scope_label, mode, mcp_server_url, writes_enabled, health_status, last_success_at, last_run_at, last_error, error_rate, rate_limit_remaining, credential_id, integration_credentials(kind, created_at, rotated_at)")
    .is("archived_at", null)
    .order("system");

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--muted)]">
        Pick how each system connects. Credentials are encrypted when you save them and can never be viewed again, only replaced.
        Every outside-write switch starts off.
      </p>
      {(connections ?? []).map((c) => {
        const cred = Array.isArray(c.integration_credentials) ? c.integration_credentials[0] : c.integration_credentials;
        const isOwnerRez = c.system === "ownerrez";
        return (
          <Card key={c.id} title={<span className="flex flex-wrap items-center gap-2">{SYSTEM_LABELS[c.system] ?? c.system}
            <Badge tone={HEALTH_TONE[c.health_status as keyof typeof HEALTH_TONE] ?? "neutral"}>{c.health_status.replace("_", " ")}</Badge>
            <Badge>{c.mode}</Badge></span>}>
            <div className="grid gap-4 md:grid-cols-3" data-testid={`integration-${c.system}`}>
              <form action={setConnectionMode} className="space-y-2">
                <input type="hidden" name="id" value={c.id} />
                <label className="block text-sm font-medium" htmlFor={`mode-${c.id}`}>Connection mode</label>
                <Select id={`mode-${c.id}`} name="mode" defaultValue={c.mode}>
                  <option value="stub">Stub (fake sample data)</option>
                  <option value="api">API (preferred)</option>
                  <option value="mcp">MCP server</option>
                  <option value="browser">Browser login (last resort)</option>
                </Select>
                <input name="mcpServerUrl" type="url" placeholder="MCP server URL (MCP mode only)" defaultValue={c.mcp_server_url ?? ""}
                  className="min-h-10 w-full rounded-lg border border-[var(--border)] bg-transparent px-3 text-sm" />
                <Button type="submit" variant="secondary">Save mode</Button>
              </form>

              <div className="space-y-2">
                <p className="text-sm font-medium">Credential</p>
                <p className="text-sm text-[var(--muted)]">
                  {cred ? `Saved ${new Date(cred.rotated_at ?? cred.created_at).toLocaleDateString()} (${cred.kind.replace("_", " ")})` : "Not set"}
                </p>
                <CredentialForm connectionId={c.id} hasCredential={Boolean(cred)} />
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium">Outside writes</p>
                {isOwnerRez ? (
                  <p className="text-sm" data-testid="ownerrez-readonly">Read-only, always. OwnerRez can never be written to, in any mode.</p>
                ) : (
                  <form action={setWritesEnabled} className="space-y-2">
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="enabled" value={c.writes_enabled ? "false" : "true"} />
                    <p className="text-sm">{c.writes_enabled ? <Badge tone="warn">On</Badge> : <Badge>Off</Badge>}</p>
                    <Button type="submit" variant="secondary">{c.writes_enabled ? "Turn writes off" : "Turn writes on"}</Button>
                  </form>
                )}
              </div>
            </div>
            <ConnectionHealth connection={c} />
          </Card>
        );
      })}
    </div>
  );
}
