import { describe, expect, it } from "vitest";
import { RateLimiter } from "../http";
import {
  CLOUDBEDS_BASE_URL, CLOUDBEDS_READ_ENDPOINTS, cbDateTime, cloudbedsStatus, cloudbedsTime, createCloudbedsApiAdapter,
  createCloudbedsClient, mapCloudbedsReservation, parseCloudbedsCredential, type CbReservation,
} from "./index";

const fastLimiter = () => new RateLimiter(1000, 1000, Date.now, async () => {});
type Call = { url: string; method: string; headers: Record<string, string> };

/** A fake Cloudbeds that answers by endpoint and records every call. */
function fakeCloudbeds(answers: Record<string, (q: URLSearchParams) => unknown>) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method ?? "GET", headers: init.headers as Record<string, string> });
    const u = new URL(url);
    const fn = answers[u.pathname.split("/").pop()!];
    if (!fn) return new Response(JSON.stringify({ success: false, message: "unknown" }), { status: 404 });
    return new Response(JSON.stringify(fn(u.searchParams)), { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const NOW = new Date("2026-12-10T15:00:00Z");
const hotels = [
  { propertyID: "111", propertyName: "Sample 27 on Park", propertyTimezone: "America/New_York" },
  { propertyID: "222", propertyName: "Sample Windmoor", propertyTimezone: "America/New_York" },
];
const rooms: Record<string, unknown[]> = {
  "111": [{ roomID: "5001-0", roomName: "101", roomTypeName: "King" }, { roomID: "5002-0", roomName: "Parking A", roomTypeName: "Parking", isVirtual: true }],
  "222": [{ roomID: "5001-0", roomName: "1", roomTypeName: "Suite" }],
};
const res1: CbReservation = {
  propertyID: "111", reservationID: "R1", dateModified: "2026-12-10 14:00:00", status: "confirmed", guestName: "Sample Guest",
  startDate: "2026-12-11", endDate: "2026-12-13", adults: "2", children: "0",
  rooms: [
    { subReservationID: "R1-1", roomID: "5001-0", roomName: "101", roomCheckIn: "2026-12-11", roomCheckOut: "2026-12-13", adults: "2", children: "0", roomStatus: "not_checked_in" },
    { subReservationID: "R1-2", roomID: null, roomCheckIn: "2026-12-11", roomCheckOut: "2026-12-12", adults: "1", children: "1", roomStatus: "not_checked_in", guestName: "Second Guest" },
  ],
};

function cb() {
  return fakeCloudbeds({
    getHotels: () => ({ success: true, data: hotels, count: 2, total: 2 }),
    getRooms: (q) => ({ success: true, data: [{ propertyID: q.get("propertyIDs"), rooms: rooms[q.get("propertyIDs")!] }], count: 1, total: 1 }),
    getReservations: () => ({ success: true, data: [res1], count: 1, total: 1 }),
    getHousekeepingStatus: (q) => ({ success: true, data: q.get("propertyID") === "111" ? [{ roomID: "5001-0", roomCondition: "dirty" }] : [{ roomID: "5001-0", roomCondition: "clean", roomBlocked: true }], count: 1, total: 1 }),
  });
}

describe("Cloudbeds credential", () => {
  it("is the API key, trimmed, with a clear message when missing", () => {
    expect(parseCloudbedsCredential("  cbat_abc  ")).toBe("cbat_abc");
    expect(() => parseCloudbedsCredential(null)).toThrow(/No Cloudbeds API key/);
    expect(() => parseCloudbedsCredential("cbat_a b")).toThrow(/spaces/);
  });
});

describe("Cloudbeds client", () => {
  it("only sends GET requests to the read list, with the key in the x-api-key header", async () => {
    const f = fakeCloudbeds({ getHotels: () => ({ success: true, data: [] }) });
    const c = createCloudbedsClient({ getApiKey: async () => "cbat_k", fetchImpl: f.fetchImpl, limiter: fastLimiter() });
    await c.read("getHotels");
    expect(f.calls[0]).toMatchObject({ url: `${CLOUDBEDS_BASE_URL}/getHotels`, method: "GET", headers: { "x-api-key": "cbat_k" } });
    // @ts-expect-error — not a read endpoint
    await expect(c.read("postHousekeepingStatus")).rejects.toThrow(/not on the read list/);
    expect(f.calls).toHaveLength(1);
  });
  it("treats success: false as an error and pages until everything is read", async () => {
    const bad = fakeCloudbeds({ getHotels: () => ({ success: false, message: "User who approved this connection is not active anymore" }) });
    const c1 = createCloudbedsClient({ getApiKey: async () => "k", fetchImpl: bad.fetchImpl, limiter: fastLimiter() });
    await expect(c1.read("getHotels")).rejects.toThrow(/not active anymore/);
    const paged = fakeCloudbeds({ getReservations: (q) => ({ success: true, data: q.get("pageNumber") === "1" ? [{ a: 1 }, { a: 2 }] : [{ a: 3 }], total: 3 }) });
    const c2 = createCloudbedsClient({ getApiKey: async () => "k", fetchImpl: paged.fetchImpl, limiter: fastLimiter() });
    expect(await c2.readAll("getReservations", {}, 2)).toHaveLength(3);
  });
});

describe("Cloudbeds mapping", () => {
  it("maps statuses, cancelled rooms and times", () => {
    expect(cloudbedsStatus("confirmed")).toBe("booked");
    expect(cloudbedsStatus("checked_in")).toBe("booked");
    expect(cloudbedsStatus("not_confirmed")).toBe("tentative");
    expect(cloudbedsStatus("canceled")).toBe("canceled");
    expect(cloudbedsStatus("no_show")).toBe("canceled");
    expect(cloudbedsStatus("confirmed", "cancelled")).toBe("canceled");
    expect(cloudbedsTime("2026-12-10 14:00:00", NOW)).toBe("2026-12-10T14:00:00.000Z");
    expect(cloudbedsTime(null, NOW)).toBe(NOW.toISOString());
    expect(cbDateTime(Date.parse("2026-12-09T05:06:07Z"))).toBe("2026-12-09 05:06:07");
  });
  it("makes one booking per room, with property-scoped room ids and per-room dates", () => {
    const out = mapCloudbedsReservation(res1, NOW);
    expect(out).toEqual([
      { externalId: "R1/R1-1", propertyExternalId: "111", roomExternalId: "111:5001-0", checkIn: "2026-12-11", checkOut: "2026-12-13", status: "booked", guestName: "Sample Guest", guestCount: 2, updatedAt: "2026-12-10T14:00:00.000Z" },
      { externalId: "R1/R1-2", propertyExternalId: "111", roomExternalId: null, checkIn: "2026-12-11", checkOut: "2026-12-12", status: "booked", guestName: "Second Guest", guestCount: 2, updatedAt: "2026-12-10T14:00:00.000Z" },
    ]);
  });
});

describe("Cloudbeds adapter", () => {
  const adapter = (f: ReturnType<typeof cb>) => createCloudbedsApiAdapter({
    getApiKey: async () => "k", now: () => NOW,
    client: createCloudbedsClient({ getApiKey: async () => "k", fetchImpl: f.fetchImpl, limiter: fastLimiter() }),
  });

  it("lists every property the key covers, with rooms (virtual ones marked as not guest rooms)", async () => {
    const list = await adapter(cb()).listProperties();
    expect(list.map((l) => l.name)).toEqual(["Sample 27 on Park", "Sample Windmoor"]);
    expect(list[0]!.rooms).toEqual([
      { externalId: "111:5001-0", name: "101", roomType: "King", kind: "room" },
      { externalId: "111:5002-0", name: "Parking A", roomType: "Parking", kind: "other" },
    ]);
    // The same Cloudbeds room id in another property stays separate.
    expect(list[1]!.rooms![0]!.externalId).toBe("222:5001-0");
  });

  it("reads changes since the last sync, plus the planning window on a first sync", async () => {
    const f = cb();
    await adapter(f).listReservationsChangedSince(new Date(NOW.getTime() - 10 * 60_000).toISOString());
    const recent = f.calls.filter((c) => c.url.includes("getReservations")).map((c) => new URL(c.url).searchParams);
    expect(recent).toHaveLength(1);
    expect(recent[0]!.get("modifiedFrom")).toBe("2026-12-09 14:50:00");
    expect(recent[0]!.get("includeAllRooms")).toBe("true");

    const g = cb();
    const out = await adapter(g).listReservationsChangedSince("");
    const first = g.calls.filter((c) => c.url.includes("getReservations")).map((c) => new URL(c.url).searchParams);
    expect(first.some((q) => q.get("checkOutFrom") === "2026-12-09" && q.get("checkInTo") === "2027-02-08")).toBe(true);
    expect(out.map((r) => r.externalId)).toEqual(["R1/R1-1", "R1/R1-2"]); // the same booking found twice is listed once
  });

  it("mirrors Cloudbeds' clean/dirty condition per room, and blocked rooms", async () => {
    expect(await adapter(cb()).listRoomStatuses!()).toEqual([
      { roomExternalId: "111:5001-0", status: "Dirty" },
      { roomExternalId: "222:5001-0", status: "Blocked" },
    ]);
  });

  it("never calls anything but GET on the read list", async () => {
    const f = cb();
    const a = adapter(f);
    await a.listProperties(); await a.listReservationsChangedSince(""); await a.listRoomStatuses!(); await a.healthCheck();
    expect(f.calls.every((c) => c.method === "GET" && (CLOUDBEDS_READ_ENDPOINTS as readonly string[]).includes(new URL(c.url).pathname.split("/").pop()!))).toBe(true);
  });

  it("says which properties it can see", async () => {
    expect((await adapter(cb()).healthCheck()).message).toBe("Connected to Cloudbeds: Sample 27 on Park, Sample Windmoor");
  });
});
