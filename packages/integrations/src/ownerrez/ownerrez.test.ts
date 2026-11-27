import { describe, expect, it, vi } from "vitest";
import { OWNERREZ_ADAPTER_METHODS } from "./adapter";
import { assertOwnerRezReadMethod, createOwnerRezHttpClient, OwnerRezWriteBlockedError } from "./http";
import {
  assertAllowedOwnerRezBrowserAction,
  assertAllowedOwnerRezMcpTool,
  installOwnerRezOutboundGuard,
} from "./guards";

describe("hard rule 1: OwnerRez is read-only in every mode", () => {
  it("the adapter interface has only read methods", () => {
    for (const m of OWNERREZ_ADAPTER_METHODS) {
      expect(m).toMatch(/^(list|get|healthCheck|capabilities)/);
    }
  });

  it("the HTTP client only ever sends GET", async () => {
    const fetchImpl = vi.fn(async () => new Response("[]", { status: 200 }));
    const client = createOwnerRezHttpClient({
      baseUrl: "https://api.ownerrez.com/v2",
      getAuthorization: async () => "Basic test-not-real",
      fetchImpl,
    });
    expect(Object.keys(client)).toEqual(["get"]);
    await client.get("properties", { active: "true" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(init.method).toBe("GET");
  });

  it.each(["POST", "PUT", "PATCH", "DELETE", "post"])("refuses %s", (m) => {
    expect(() => assertOwnerRezReadMethod(m)).toThrow(OwnerRezWriteBlockedError);
  });

  it("the outbound guard blocks any non-GET request to ownerrez.com, from any code", async () => {
    const base = vi.fn(async () => new Response("ok"));
    const target = { fetch: base as unknown as typeof fetch };
    installOwnerRezOutboundGuard(target);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      await expect(target.fetch("https://api.ownerrez.com/v2/bookings", { method })).rejects.toThrow(
        OwnerRezWriteBlockedError,
      );
      await expect(
        target.fetch(new Request("https://app.ownerrez.com/x", { method })),
      ).rejects.toThrow(OwnerRezWriteBlockedError);
    }
    await target.fetch("https://api.ownerrez.com/v2/properties");
    await target.fetch("https://api.example.com/x", { method: "POST" });
    expect(base).toHaveBeenCalledTimes(2);
  });

  it("MCP mode only calls allowlisted read tools", () => {
    const allow = new Set(["list_properties", "get_booking", "delete_booking"]);
    expect(() => assertAllowedOwnerRezMcpTool("list_properties", allow)).not.toThrow();
    expect(() => assertAllowedOwnerRezMcpTool("get_booking", allow)).not.toThrow();
    // Even if a write tool sneaks onto the allowlist, the read-name check blocks it.
    expect(() => assertAllowedOwnerRezMcpTool("delete_booking", allow)).toThrow();
    expect(() => assertAllowedOwnerRezMcpTool("create_booking", allow)).toThrow();
    expect(() => assertAllowedOwnerRezMcpTool("list_properties")).toThrow(); // default allowlist is empty
  });

  it("browser mode allows navigation, reading, login and search only", () => {
    const ok = [
      { kind: "navigate", url: "https://app.ownerrez.com/bookings" },
      { kind: "read" },
      { kind: "type", field: "login_username" },
      { kind: "type", field: "search" },
      { kind: "click", role: "login_submit", label: "Log in" },
      { kind: "click", role: "link", label: "Bookings" },
      { kind: "click", role: "pagination", label: "Next page" },
    ];
    for (const a of ok) expect(() => assertAllowedOwnerRezBrowserAction(a)).not.toThrow();

    const blocked = [
      { kind: "click", role: "button", label: "Save" },
      { kind: "click", role: "link", label: "Delete booking" },
      { kind: "click", role: "link", label: "Send message" },
      { kind: "type", field: "guest_notes" },
      { kind: "navigate", url: "https://app.ownerrez.com/bookings/123/cancel" },
      { kind: "navigate", url: "https://evil.example.com" },
      { kind: "evaluate", script: "document.forms[0].submit()" },
    ];
    for (const a of blocked) expect(() => assertAllowedOwnerRezBrowserAction(a)).toThrow();
  });
});
