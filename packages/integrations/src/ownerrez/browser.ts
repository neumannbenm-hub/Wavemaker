/**
 * OwnerRez browser-login mode (last resort, read only).
 * The adapter never touches the page directly: it asks a BrowserDriver to run
 * actions, and every action is checked against the read-only allowlist
 * BEFORE it runs. The real Playwright driver arrives in Phase 2 (in the
 * worker); tests use a fake driver.
 */
import type { PmsListing, PmsReservation } from "../pms";
import type { AdapterCapabilities, HealthResult } from "../types";
import type { OwnerRezAdapter } from "./adapter";
import { assertAllowedOwnerRezBrowserAction, type BrowserAction } from "./guards";

export interface BrowserDriver {
  /** Perform one action. Returns extracted data for "read" actions. */
  run(action: BrowserAction): Promise<unknown>;
}

const BASE = "https://app.ownerrez.com";

export function createOwnerRezBrowserAdapter(opts: { driver: BrowserDriver | null }): OwnerRezAdapter {
  const run = async (action: BrowserAction) => {
    assertAllowedOwnerRezBrowserAction(action);
    if (!opts.driver) throw new Error("Browser-login mode arrives in Phase 2.");
    return opts.driver.run(action);
  };

  return {
    async listProperties(): Promise<PmsListing[]> {
      await run({ kind: "navigate", url: `${BASE}/properties` });
      return (await run({ kind: "read", selector: "properties-table" })) as PmsListing[];
    },
    async listReservationsChangedSince(): Promise<PmsReservation[]> {
      await run({ kind: "navigate", url: `${BASE}/bookings` });
      return (await run({ kind: "read", selector: "bookings-table" })) as PmsReservation[];
    },
    async healthCheck(): Promise<HealthResult> {
      if (!opts.driver) return { status: "not_configured", message: "Browser-login mode arrives in Phase 2.", checkedAt: new Date().toISOString() };
      return { status: "healthy", checkedAt: new Date().toISOString() };
    },
    capabilities(): AdapterCapabilities {
      return { mode: "browser", reads: ["listProperties", "listReservationsChangedSince"], writes: [] };
    },
  };
}
