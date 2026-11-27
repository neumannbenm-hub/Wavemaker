/**
 * Read-only guards for the OwnerRez MCP and browser-login modes, plus a
 * process-wide outbound guard. Hard rule 1.
 */
import { OwnerRezWriteBlockedError } from "./http";

const OWNERREZ_HOST = /(^|\.)ownerrez\.com$/i;

/**
 * Wraps the global fetch so that ANY non-GET/HEAD request to an ownerrez.com
 * host throws, whichever code sends it. Installed at worker and server start.
 */
export function installOwnerRezOutboundGuard(target: { fetch: typeof fetch } = globalThis): void {
  const original = target.fetch;
  if ((original as { __ownerrezGuard?: boolean }).__ownerrezGuard) return;
  const guarded = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input.toString() : input.url);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (OWNERREZ_HOST.test(url.hostname) && method !== "GET" && method !== "HEAD") {
      throw new OwnerRezWriteBlockedError(method);
    }
    return original(input, init);
  }) as typeof fetch & { __ownerrezGuard?: boolean };
  guarded.__ownerrezGuard = true;
  target.fetch = guarded;
}

// ---------------------------------------------------------------------------
// MCP mode: only tools on this allowlist may be called. The list is filled
// in Phase 2 once we see the real OwnerRez MCP server's tool names, and every
// entry must also look like a read (get/list/search/find/read).
// ---------------------------------------------------------------------------
export const OWNERREZ_MCP_READ_TOOLS: ReadonlySet<string> = new Set<string>([]);

const READ_TOOL_NAME = /^(get|list|search|find|read|fetch)[_-]/i;

export class OwnerRezMcpToolBlockedError extends Error {
  constructor(tool: string) {
    super(`OwnerRez MCP tool "${tool}" is not on the read-only allowlist.`);
    this.name = "OwnerRezMcpToolBlockedError";
  }
}

export function assertAllowedOwnerRezMcpTool(tool: string, allowlist = OWNERREZ_MCP_READ_TOOLS): void {
  if (!allowlist.has(tool) || !READ_TOOL_NAME.test(tool)) throw new OwnerRezMcpToolBlockedError(tool);
}

// ---------------------------------------------------------------------------
// Browser-login mode: the agent may only navigate and read. Typing is allowed
// only into the login form and search/filter fields; clicks only on links,
// tabs, pagination, search and filter controls.
// ---------------------------------------------------------------------------
export type BrowserAction =
  | { kind: "navigate"; url: string }
  | { kind: "read"; selector?: string }
  | { kind: "screenshot" }
  | { kind: "type"; field: "login_username" | "login_password" | "search" | "filter" | string; label?: string }
  | { kind: "click"; role: "link" | "tab" | "pagination" | "search_button" | "filter" | "login_submit" | string; label: string }
  | { kind: string; [key: string]: unknown };

const ALLOWED_TYPE_FIELDS = new Set(["login_username", "login_password", "search", "filter"]);
const ALLOWED_CLICK_ROLES = new Set(["link", "tab", "pagination", "search_button", "filter", "login_submit"]);
const DANGEROUS_LABEL =
  /\b(save|submit|delete|remove|send|update|confirm|cancel|approve|charge|refund|pay|book|create|add|edit|apply|publish|archive|block|unblock|post)\b/i;

export class OwnerRezBrowserActionBlockedError extends Error {
  constructor(reason: string) {
    super(`OwnerRez browser action blocked (read-only): ${reason}`);
    this.name = "OwnerRezBrowserActionBlockedError";
  }
}

export function assertAllowedOwnerRezBrowserAction(action: BrowserAction): void {
  switch (action.kind) {
    case "navigate": {
      const url = new URL(String(action.url));
      if (!OWNERREZ_HOST.test(url.hostname)) throw new OwnerRezBrowserActionBlockedError(`navigation outside OwnerRez (${url.hostname})`);
      if (/\/(delete|remove|cancel|send|charge|refund)\b/i.test(url.pathname)) {
        throw new OwnerRezBrowserActionBlockedError(`navigation to an action URL (${url.pathname})`);
      }
      return;
    }
    case "read":
    case "screenshot":
      return;
    case "type":
      if (!ALLOWED_TYPE_FIELDS.has(String(action.field))) {
        throw new OwnerRezBrowserActionBlockedError(`typing into "${String(action.field)}" is not allowed`);
      }
      return;
    case "click": {
      const role = String(action.role);
      const label = String(action.label ?? "");
      if (!ALLOWED_CLICK_ROLES.has(role)) throw new OwnerRezBrowserActionBlockedError(`clicking a "${role}" is not allowed`);
      const isLoginSubmit = role === "login_submit" && /^(log ?in|sign ?in|continue|next)$/i.test(label.trim());
      if (!isLoginSubmit && DANGEROUS_LABEL.test(label)) {
        throw new OwnerRezBrowserActionBlockedError(`clicking "${label}" could change data`);
      }
      return;
    }
    default:
      throw new OwnerRezBrowserActionBlockedError(`unknown action "${String(action.kind)}"`);
  }
}
