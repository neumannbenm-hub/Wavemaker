/**
 * Minimal MCP client (JSON-RPC 2.0 over HTTP, "streamable HTTP" transport).
 * Used by adapters in MCP mode. Every tool call goes through the adapter's
 * allowlist first; this client itself has no knowledge of which tools are safe.
 */
import { HttpError, withRetry } from "./http";

export interface McpClient {
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
}

export function createMcpClient(opts: { url: string; token?: string; fetchImpl?: typeof fetch }): McpClient {
  const doFetch = opts.fetchImpl ?? fetch;
  let sessionId: string | null = null;
  let nextId = 1;

  async function rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    return withRetry(async () => {
      const headers: Record<string, string> = {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      };
      if (opts.token) headers.authorization = `Bearer ${opts.token}`;
      if (sessionId) headers["mcp-session-id"] = sessionId;
      const res = await doFetch(opts.url, {
        method: "POST", // JSON-RPC to the MCP server, never to a booking system directly
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
      });
      if (!res.ok) throw new HttpError(res.status, `MCP ${method} failed (${res.status})`);
      sessionId = res.headers.get("mcp-session-id") ?? sessionId;
      const text = await res.text();
      const json = text.trim().startsWith("{")
        ? JSON.parse(text)
        : JSON.parse(text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("") || "{}");
      if (json.error) throw new Error(`MCP ${method} error: ${json.error.message ?? "unknown"}`);
      return json.result;
    });
  }

  let initialized = false;
  return {
    async callTool(name, args) {
      if (!initialized) {
        await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "bg-ops", version: "1.0" } });
        initialized = true;
      }
      const result = (await rpc("tools/call", { name, arguments: args })) as { content?: { type: string; text?: string }[]; structuredContent?: unknown };
      if (result?.structuredContent) return result.structuredContent;
      const text = result?.content?.find((c) => c.type === "text")?.text;
      try {
        return text ? JSON.parse(text) : null;
      } catch {
        return text;
      }
    },
  };
}
