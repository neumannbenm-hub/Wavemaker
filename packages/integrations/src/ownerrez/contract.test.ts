/**
 * Contract tests: every OwnerRez connection mode returns the same shape from
 * the same recorded (fake) data, and none of them can write (hard rule 1).
 */
import { describe, expect, it } from "vitest";
import type { McpClient } from "../mcp-client";
import type { PmsListing, PmsReservation } from "../pms";
import type { OwnerRezAdapter } from "./adapter";
import { createOwnerRezApiAdapter, mapOwnerRezBooking } from "./api";
import { createOwnerRezBrowserAdapter, type BrowserDriver } from "./browser";
import type { BrowserAction } from "./guards";
import { createOwnerRezMcpAdapter } from "./mcp";
import { createOwnerRezStubAdapter } from "./stub";

// Recorded fixture (fake values only).
const FIXTURE = {
  properties: { items: [{ id: 1001, name: "Sample Lakeview Cottage", active: true }, { id: 1003, name: "Sample Orchard Cabin", active: false }], next_page_url: null },
  bookings: {
    items: [
      { id: 501, property_id: 1001, arrival: "2026-12-01", departure: "2026-12-04", status: "active", adults: 2, children: 1, guest: { first_name: "Sample", last_name: "Guest" }, updated_utc: "2026-11-20T10:00:00Z" },
      { id: 502, property_id: 1001, arrival: "2026-12-05", departure: "2026-12-07", status: "canceled", adults: 2, updated_utc: "2026-11-21T10:00:00Z" },
      { id: 503, property_id: 1001, arrival: "2026-12-10", departure: "2026-12-12", is_block: true, updated_utc: "2026-11-21T10:00:00Z" },
    ],
    next_page_url: null,
  },
};
const EXPECTED_LISTINGS: PmsListing[] = [
  { externalId: "1001", name: "Sample Lakeview Cottage", active: true },
  { externalId: "1003", name: "Sample Orchard Cabin", active: false },
];
const EXPECTED_RES = FIXTURE.bookings.items.map(mapOwnerRezBooking);

interface ModeUnderTest {
  name: string;
  make: () => { adapter: OwnerRezAdapter; assertNoWrites: () => void };
}

const modes: ModeUnderTest[] = [
  {
    name: "api",
    make: () => {
      const methods: string[] = [];
      const fetchImpl = (async (url: URL, init: RequestInit) => {
        methods.push(init.method ?? "GET");
        const body = url.pathname.endsWith("/properties") ? FIXTURE.properties : FIXTURE.bookings;
        return new Response(JSON.stringify(body), { status: 200 });
      }) as unknown as typeof fetch;
      const adapter = createOwnerRezApiAdapter({ getAuthorization: async () => "Basic test-not-real", fetchImpl });
      return { adapter, assertNoWrites: () => expect(new Set(methods)).toEqual(new Set(["GET"])) };
    },
  },
  {
    name: "mcp",
    make: () => {
      const tools: string[] = [];
      const client: McpClient = {
        async callTool(name) {
          tools.push(name);
          return name === "list_properties" ? FIXTURE.properties : FIXTURE.bookings;
        },
      };
      const adapter = createOwnerRezMcpAdapter({ client, tools: { listProperties: "list_properties", listBookings: "list_bookings" } });
      return { adapter, assertNoWrites: () => expect(tools.every((t) => /^list_/.test(t))).toBe(true) };
    },
  },
  {
    name: "browser",
    make: () => {
      const actions: BrowserAction[] = [];
      const driver: BrowserDriver = {
        async run(a) {
          actions.push(a);
          if (a.kind !== "read") return null;
          return a.selector === "properties-table" ? EXPECTED_LISTINGS : EXPECTED_RES;
        },
      };
      const adapter = createOwnerRezBrowserAdapter({ driver });
      return { adapter, assertNoWrites: () => expect(actions.every((a) => a.kind === "navigate" || a.kind === "read")).toBe(true) };
    },
  },
];

describe.each(modes)("OwnerRez $name mode", ({ make }) => {
  it("reads listings and bookings into the shared shape", async () => {
    const { adapter, assertNoWrites } = make();
    expect(await adapter.listProperties()).toEqual(EXPECTED_LISTINGS);
    const res = await adapter.listReservationsChangedSince("2026-11-01T00:00:00Z");
    expect(res).toEqual(EXPECTED_RES);
    expect(res.map((r) => r.status)).toEqual(["booked", "canceled", "blocked"]);
    assertNoWrites();
  });

  it("declares no write capabilities and has no write methods", () => {
    const { adapter } = make();
    expect(adapter.capabilities().writes).toEqual([]);
    for (const key of Object.keys(adapter)) expect(key).toMatch(/^(list|get|healthCheck|capabilities|rateLimitRemaining)/);
  });
});

describe("OwnerRez stub mode", () => {
  it("has the same shape and no writes", async () => {
    const adapter = createOwnerRezStubAdapter({ today: new Date("2026-12-01T12:00:00Z") });
    const listings = await adapter.listProperties();
    expect(listings.length).toBeGreaterThan(0);
    const res: PmsReservation[] = await adapter.listReservationsChangedSince("2026-01-01T00:00:00Z");
    expect(res.every((r) => r.checkOut > r.checkIn)).toBe(true);
    expect(adapter.capabilities().writes).toEqual([]);
  });

  it("applies simulated changes (stub only)", async () => {
    const adapter = createOwnerRezStubAdapter({ today: new Date("2026-12-01T12:00:00Z"), overrides: { "OR-1001-B1": { status: "canceled" } } });
    const res = await adapter.listReservationsChangedSince("");
    expect(res.find((r) => r.externalId === "OR-1001-B1")!.status).toBe("canceled");
  });
});

describe("guards apply in MCP and browser modes", () => {
  it("MCP refuses tools outside the read allowlist even if mapped", async () => {
    const client: McpClient = { async callTool() { return { items: [] }; } };
    const adapter = createOwnerRezMcpAdapter({ client, tools: { listProperties: "update_property", listBookings: "list_bookings" } });
    await expect(adapter.listProperties()).rejects.toThrow(/allowlist/);
  });
  it("MCP with no tools configured refuses everything", async () => {
    const client: McpClient = { async callTool() { return {}; } };
    await expect(createOwnerRezMcpAdapter({ client, tools: null }).listProperties()).rejects.toThrow();
  });
});
