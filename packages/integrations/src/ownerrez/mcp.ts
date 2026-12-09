/**
 * OwnerRez MCP mode (read only). Calls only the tools named in the mapping,
 * and every call is checked against the read-only allowlist first.
 * The tool names are configured in Phase 2, once the real OwnerRez MCP server
 * is chosen; until then the allowlist is empty and every call is refused.
 */
import type { McpClient } from "../mcp-client";
import type { AdapterCapabilities, HealthResult } from "../types";
import type { OwnerRezAdapter } from "./adapter";
import { mapOwnerRezBooking } from "./api";
import { assertAllowedOwnerRezMcpTool } from "./guards";

export interface OwnerRezMcpToolMap {
  listProperties: string;
  listBookings: string;
}

export function createOwnerRezMcpAdapter(opts: { client: McpClient; tools: OwnerRezMcpToolMap | null }): OwnerRezAdapter {
  const allowlist = new Set(opts.tools ? [opts.tools.listProperties, opts.tools.listBookings] : []);
  const call = async (tool: string | undefined, args: Record<string, unknown>) => {
    if (!tool) throw new Error("OwnerRez MCP tools are not set up yet (Phase 2).");
    assertAllowedOwnerRezMcpTool(tool, allowlist);
    return opts.client.callTool(tool, args);
  };
  const items = (r: unknown): Record<string, unknown>[] =>
    Array.isArray(r) ? r : Array.isArray((r as { items?: unknown[] })?.items) ? ((r as { items: Record<string, unknown>[] }).items) : [];

  return {
    async listProperties() {
      const r = await call(opts.tools?.listProperties, {});
      return items(r).map((p) => ({ externalId: String(p.id), name: String(p.name ?? ""), active: p.active !== false }));
    },
    async listReservationsChangedSince(sinceIso) {
      const r = await call(opts.tools?.listBookings, { since_utc: sinceIso });
      return items(r).map((b) => mapOwnerRezBooking(b as unknown as Parameters<typeof mapOwnerRezBooking>[0]));
    },
    async healthCheck(): Promise<HealthResult> {
      if (!opts.tools) return { status: "not_configured", message: "MCP tool names not set up yet.", checkedAt: new Date().toISOString() };
      try {
        await this.listProperties();
        return { status: "healthy", checkedAt: new Date().toISOString() };
      } catch (e) {
        return { status: "failing", message: e instanceof Error ? e.message : "error", checkedAt: new Date().toISOString() };
      }
    },
    capabilities(): AdapterCapabilities {
      return { mode: "mcp", reads: ["listProperties", "listReservationsChangedSince"], writes: [] };
    },
  };
}
