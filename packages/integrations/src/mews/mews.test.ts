import { describe, expect, it } from "vitest";
import { RateLimiter } from "../http";
import {
  MEWS_READ_OPERATIONS, MEWS_STATE_FOR, createMewsApiAdapter, createMewsClient, createMewsRoomStatusWriter,
  localParts, mapMewsReservation, mewsStatus, parseMewsCredential, windows,
} from "./index";

const cred = { clientToken: "client-x", accessToken: "access-x", environment: "demo" as const };
const fastLimiter = () => new RateLimiter(1000, 1000, Date.now, async () => {});
type Call = { url: string; body: Record<string, unknown> };

/** A fake Mews that answers by operation and records every call. */
function fakeMews(answers: Record<string, (body: Record<string, unknown>) => unknown>) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    calls.push({ url, body });
    const op = url.split("/api/connector/v1/")[1]!;
    const fn = answers[op];
    if (!fn) return new Response(JSON.stringify({ Message: "unknown" }), { status: 404 });
    return new Response(JSON.stringify(fn(body)), { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const enterprise = { Id: "ent-1", Name: "Sample Warren", TimeZoneIdentifier: "America/New_York" };

describe("Mews credentials", () => {
  it("reads the saved JSON and defaults to production", () => {
    expect(parseMewsCredential(JSON.stringify({ clientToken: "a", accessToken: "b" }))).toEqual({ clientToken: "a", accessToken: "b", environment: "production" });
    expect(parseMewsCredential(JSON.stringify({ clientToken: "a", accessToken: "b", environment: "demo" })).environment).toBe("demo");
  });
  it("explains what's missing", () => {
    expect(() => parseMewsCredential(null)).toThrow(/No Mews tokens/);
    expect(() => parseMewsCredential("not json")).toThrow(/expected form/);
    expect(() => parseMewsCredential(JSON.stringify({ clientToken: "a" }))).toThrow(/Both/);
  });
});

describe("Mews client", () => {
  it("posts to the right address with the tokens in the body", async () => {
    const m = fakeMews({ "configuration/get": () => ({ Enterprise: enterprise }) });
    const c = createMewsClient({ getCredentials: async () => cred, fetchImpl: m.fetchImpl, limiter: fastLimiter() });
    await c.read("configuration/get", {});
    expect(m.calls[0]!.url).toBe("https://api.mews-demo.com/api/connector/v1/configuration/get");
    expect(m.calls[0]!.body).toMatchObject({ ClientToken: "client-x", AccessToken: "access-x", Client: expect.stringContaining("Book and Gather") });
  });
  it("refuses anything that isn't on the read list, before any request", async () => {
    const m = fakeMews({});
    const c = createMewsClient({ getCredentials: async () => cred, fetchImpl: m.fetchImpl, limiter: fastLimiter() });
    await expect(c.read("resources/update" as never, {})).rejects.toThrow(/not on the read list/);
    await expect(c.read("reservations/add" as never, {})).rejects.toThrow(/not on the read list/);
    expect(m.calls).toHaveLength(0);
    expect(MEWS_READ_OPERATIONS.every((op) => /get/i.test(op))).toBe(true);
  });
  it("follows the cursor until Mews has no more pages", async () => {
    let n = 0;
    const m = fakeMews({ "resources/getAll": () => (++n < 3 ? { Resources: [{ Id: `r${n}` }], Cursor: `c${n}` } : { Resources: [{ Id: "r3" }], Cursor: null }) });
    const c = createMewsClient({ getCredentials: async () => cred, fetchImpl: m.fetchImpl, limiter: fastLimiter() });
    const all = await c.readAll<{ Id: string }>("resources/getAll", { Extent: { Resources: true } }, "Resources");
    expect(all.map((r) => r.Id)).toEqual(["r1", "r2", "r3"]);
    expect(m.calls[1]!.body.Limitation).toEqual({ Count: 1000, Cursor: "c1" });
  });
});

describe("Mews mapping", () => {
  it("maps reservation states", () => {
    expect(["Confirmed", "Started", "Processed"].map(mewsStatus)).toEqual(["booked", "booked", "booked"]);
    expect(mewsStatus("Canceled")).toBe("canceled");
    expect(["Optional", "Inquired", "Requested"].map(mewsStatus)).toEqual(["tentative", "tentative", "tentative"]);
  });
  it("uses the hotel's own time zone for dates and times", () => {
    expect(localParts("2026-12-05T03:30:00Z", "America/New_York")).toEqual({ date: "2026-12-04", time: "22:30" });
    const r = mapMewsReservation({ Id: "res-1", State: "Confirmed", AccountId: "cust-1", AccountType: "Customer", UpdatedUtc: "2026-12-01T00:00:00Z",
      AssignedResourceId: "room-101", ScheduledStartUtc: "2026-12-10T20:00:00Z", ScheduledEndUtc: "2026-12-12T16:00:00Z",
      PersonCounts: [{ Count: 2 }, { Count: 1 }] }, enterprise, new Map([["cust-1", "Sample Guest"]]));
    expect(r).toMatchObject({ externalId: "res-1", propertyExternalId: "ent-1", roomExternalId: "room-101", checkIn: "2026-12-10", checkOut: "2026-12-12",
      checkInTime: "15:00", checkOutTime: "11:00", status: "booked", guestName: "Sample Guest", guestCount: 3 });
  });
  it("splits long time ranges into windows Mews accepts (3 months at most)", () => {
    const w = windows(Date.parse("2026-01-01T00:00:00Z"), Date.parse("2026-12-31T00:00:00Z"));
    expect(w.length).toBe(5);
    for (const x of w) expect(Date.parse(x.EndUtc) - Date.parse(x.StartUtc)).toBeLessThanOrEqual(89 * 86_400_000);
  });
});

describe("Mews adapter", () => {
  const answers = {
    "configuration/get": () => ({ Enterprise: enterprise }),
    "resources/getAll": () => ({ Resources: [
      { Id: "room-101", Name: "101", IsActive: true, State: "Dirty", Data: { Discriminator: "Space", Value: { FloorNumber: "1" } } },
      { Id: "bed-1", Name: "Bed", IsActive: true, State: "Clean", Data: { Discriminator: "Object", Value: {} } },
    ], Cursor: null }),
    "services/getAll": () => ({ Services: [{ Id: "svc-stay", IsActive: true, Data: { Discriminator: "Bookable" } }], Cursor: null }),
    "resourceCategories/getAll": () => ({ ResourceCategories: [{ Id: "cat-king", IsActive: true, Type: "Room", Names: { "en-US": "King" } }], Cursor: null }),
    "resourceCategoryAssignments/getAll": () => ({ ResourceCategoryAssignments: [{ ResourceId: "room-101", CategoryId: "cat-king", IsActive: true }], Cursor: null }),
    "reservations/getAll/2023-06-06": (b: Record<string, unknown>) => ({ Reservations: b.UpdatedUtc ? [
      { Id: "res-1", State: "Confirmed", AccountId: "cust-1", AccountType: "Customer", UpdatedUtc: "2026-12-04T00:00:00Z", AssignedResourceId: "room-101",
        ScheduledStartUtc: "2026-12-10T20:00:00Z", ScheduledEndUtc: "2026-12-12T16:00:00Z", PersonCounts: [{ Count: 2 }] },
    ] : [], Cursor: null }),
    "customers/getAll": () => ({ Customers: [{ Id: "cust-1", FirstName: "Sample", LastName: "Guest" }], Cursor: null }),
  };

  it("reads the hotel with its rooms (spaces only) and room types", async () => {
    const m = fakeMews(answers);
    const a = createMewsApiAdapter({ getCredentials: async () => cred, client: createMewsClient({ getCredentials: async () => cred, fetchImpl: m.fetchImpl, limiter: fastLimiter() }) });
    const [l] = await a.listProperties();
    expect(l).toEqual({ externalId: "ent-1", name: "Sample Warren", active: true, rooms: [{ externalId: "room-101", name: "101", roomType: "King", floor: "1", kind: "room" }] });
    expect(await a.listRoomStatuses!()).toEqual([{ roomExternalId: "room-101", status: "Dirty" }]);
    expect((await a.healthCheck()).status).toBe("healthy");
  });

  it("reads changes since the last sync, plus the whole horizon on a first sync, with guest names", async () => {
    const m = fakeMews(answers);
    const now = new Date("2026-12-05T12:00:00Z");
    const a = createMewsApiAdapter({ getCredentials: async () => cred, now: () => now, horizonDays: 60,
      client: createMewsClient({ getCredentials: async () => cred, fetchImpl: m.fetchImpl, limiter: fastLimiter() }) });
    const first = await a.listReservationsChangedSince("2026-11-05T12:00:00Z");
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ roomExternalId: "room-101", guestName: "Sample Guest", guestCount: 2, status: "booked" });
    const resCalls = m.calls.filter((c) => c.url.endsWith("reservations/getAll/2023-06-06"));
    expect(resCalls.some((c) => c.body.CollidingUtc)).toBe(true);

    m.calls.length = 0;
    await a.listReservationsChangedSince("2026-12-05T11:50:00Z");
    expect(m.calls.filter((c) => c.url.endsWith("reservations/getAll/2023-06-06")).every((c) => c.body.UpdatedUtc && !c.body.CollidingUtc)).toBe(true);
  });

  it("never calls a write operation while reading", async () => {
    const m = fakeMews(answers);
    const a = createMewsApiAdapter({ getCredentials: async () => cred, client: createMewsClient({ getCredentials: async () => cred, fetchImpl: m.fetchImpl, limiter: fastLimiter() }) });
    await a.listProperties();
    await a.listReservationsChangedSince(new Date(Date.now() - 30 * 86_400_000).toISOString());
    await a.listRoomStatuses!();
    expect(m.calls.every((c) => (MEWS_READ_OPERATIONS as readonly string[]).includes(c.url.split("/api/connector/v1/")[1]!))).toBe(true);
  });
});

describe("Mews room status write-back", () => {
  it("sends only the room's state to resources/update", async () => {
    const m = fakeMews({ "resources/update": () => ({}) });
    const w = createMewsRoomStatusWriter({ getCredentials: async () => cred, fetchImpl: m.fetchImpl });
    const res = await w.writeRoomStatus("room-101", "inspected");
    expect(res.ok).toBe(true);
    expect(res.stub).toBe(false);
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0]!.url).toBe("https://api.mews-demo.com/api/connector/v1/resources/update");
    expect(m.calls[0]!.body.ResourceUpdates).toEqual([{ ResourceId: "room-101", State: { Value: "Inspected" } }]);
  });
  it("maps every room status the app uses", () => {
    expect(MEWS_STATE_FOR).toEqual({ dirty: "Dirty", in_progress: "Dirty", clean: "Clean", inspected: "Inspected", out_of_order: "OutOfOrder", out_of_service: "OutOfService" });
  });
  it("refuses an unknown status without calling Mews", async () => {
    const m = fakeMews({});
    const w = createMewsRoomStatusWriter({ getCredentials: async () => cred, fetchImpl: m.fetchImpl });
    await expect(w.writeRoomStatus("room-101", "sparkly")).rejects.toThrow(/No Mews room state/);
    expect(m.calls).toHaveLength(0);
  });
});
