/**
 * Turno adapter. Two-way sync of jobs, problems and assignments comes in
 * Phase 2; writes will run only while the Owner's Turno write switch is on
 * (hard rule 6). Phase 1 has the health check only.
 */
import type { AdapterCapabilities, BaseAdapter, ConnectionMode, HealthResult } from "../types";

export function createTurnoAdapter(mode: ConnectionMode): BaseAdapter {
  return {
    async healthCheck(): Promise<HealthResult> {
      return mode === "stub"
        ? { status: "healthy", message: "Stub mode (fake sample data)", checkedAt: new Date().toISOString() }
        : { status: "not_configured", message: "Turno sync arrives in Phase 2.", checkedAt: new Date().toISOString() };
    },
    capabilities(): AdapterCapabilities {
      return { mode, reads: [], writes: [] };
    },
  };
}
