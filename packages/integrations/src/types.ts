export type ConnectionMode = "stub" | "api" | "mcp" | "browser";

export type HealthStatus = "not_configured" | "healthy" | "degraded" | "failing" | "needs_login";

export interface HealthResult {
  status: HealthStatus;
  message?: string;
  checkedAt: string;
}

/** Which adapter methods this connection mode supports. */
export interface AdapterCapabilities {
  mode: ConnectionMode;
  reads: readonly string[];
  writes: readonly string[];
}

/** Every adapter, for every system, implements this base. */
export interface BaseAdapter {
  healthCheck(): Promise<HealthResult>;
  capabilities(): AdapterCapabilities;
}
