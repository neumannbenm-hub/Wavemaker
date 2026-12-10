/**
 * Picks the adapter for a connection's mode. Sync code and agent tools only
 * talk to the interface, so switching modes in Settings needs no code change.
 */
import { createHotelStubSource, CLOUDBEDS_STUB_LISTING, MEWS_STUB_LISTING } from "./hotel-stub";
import { createCloudbedsApiAdapter, parseCloudbedsCredential } from "./cloudbeds";
import { createMcpClient } from "./mcp-client";
import { createMewsApiAdapter, parseMewsCredential } from "./mews";
import {
  createOwnerRezApiAdapter, createOwnerRezBrowserAdapter, createOwnerRezMcpAdapter, createOwnerRezStubAdapter,
  type BrowserDriver, type OwnerRezMcpToolMap, type StubOverrides,
} from "./ownerrez";
import { unsupportedSource, type ReservationSource } from "./pms";
import type { ConnectionMode } from "./types";

export interface SourceContext {
  /** Decrypted only in the worker, only when needed. */
  getCredential: () => Promise<string | null>;
  mcpServerUrl?: string | null;
  ownerRezMcpTools?: OwnerRezMcpToolMap | null;
  browserDriver?: BrowserDriver | null;
  stubOverrides?: StubOverrides;
  today?: Date;
  /** Days ahead to read on a first sync. */
  horizonDays?: number;
}

export type PmsSystem = "ownerrez" | "cloudbeds" | "mews";

export function createReservationSource(system: PmsSystem, mode: ConnectionMode, ctx: SourceContext): ReservationSource {
  if (system === "ownerrez") {
    switch (mode) {
      case "stub":
        return createOwnerRezStubAdapter({ today: ctx.today, overrides: ctx.stubOverrides });
      case "api":
        return createOwnerRezApiAdapter({
          getAuthorization: async () => {
            const cred = await ctx.getCredential();
            if (!cred) throw new Error("No OwnerRez credential saved.");
            // Stored as "email:token" for OwnerRez's basic auth.
            return `Basic ${Buffer.from(cred).toString("base64")}`;
          },
        });
      case "mcp":
        if (!ctx.mcpServerUrl) return unsupportedSource(system, mode, "Set the MCP server URL in Settings → Integrations.");
        return createOwnerRezMcpAdapter({
          client: createMcpClient({ url: ctx.mcpServerUrl, token: undefined }),
          tools: ctx.ownerRezMcpTools ?? null,
        });
      case "browser":
        return createOwnerRezBrowserAdapter({ driver: ctx.browserDriver ?? null });
    }
  }
  if (mode === "stub") {
    return createHotelStubSource(system, system === "cloudbeds" ? CLOUDBEDS_STUB_LISTING : MEWS_STUB_LISTING, ctx.today);
  }
  if (system === "mews" && mode === "api") {
    return createMewsApiAdapter({ getCredentials: async () => parseMewsCredential(await ctx.getCredential()), horizonDays: ctx.horizonDays });
  }
  if (system === "cloudbeds" && mode === "api") {
    return createCloudbedsApiAdapter({ getApiKey: async () => parseCloudbedsCredential(await ctx.getCredential()), horizonDays: ctx.horizonDays });
  }
  return unsupportedSource(system, mode, `${system === "cloudbeds" ? "Cloudbeds" : "Mews"} connects in API mode only.`);
}
