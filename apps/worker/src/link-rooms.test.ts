import { describe, expect, it } from "vitest";
import type { Sql } from "./db";
import { linkRooms } from "./sync";

type Unit = { id: string; name: string; pms_unit_id: string | null; room_type: string | null; floor: string | null };

/** A tiny in-memory units table that understands the three statements linkRooms uses. */
function fakeUnits(initial: Unit[]) {
  const units = initial.map((u) => ({ ...u }));
  const sql = (async (text: string, v: unknown[] = []) => {
    if (text.startsWith("select")) return units.map(({ id, name, pms_unit_id }) => ({ id, name, pms_unit_id }));
    if (text.startsWith("insert")) {
      const [, name, room_type, floor, pms_unit_id] = v as string[];
      if (units.some((u) => u.name === name)) return [];
      const u = { id: `new-${units.length}`, name: name!, room_type: room_type ?? null, floor: floor ?? null, pms_unit_id: pms_unit_id! };
      units.push(u);
      return [{ id: u.id }];
    }
    const u = units.find((x) => x.id === v[0])!;
    if (text.includes("set pms_unit_id")) { u.pms_unit_id = v[1] as string; u.room_type ??= (v[2] as string) ?? null; u.floor ??= (v[3] as string) ?? null; }
    else { u.room_type ??= (v[1] as string) ?? null; u.floor ??= (v[2] as string) ?? null; }
    return [];
  }) as Sql;
  return { units, sql };
}

describe("linking booking-system rooms to the app's rooms", () => {
  it("links by name, adds missing guest rooms, skips parking and unknown spaces", async () => {
    const f = fakeUnits([
      { id: "u101", name: "101", pms_unit_id: null, room_type: null, floor: null },
      { id: "u102", name: "102", pms_unit_id: "m-102", room_type: "Queen", floor: null },
    ]);
    const n = await linkRooms(f.sql, "p1", [
      { externalId: "m-101", name: " 101 ", roomType: "King", floor: "1", kind: "room" },
      { externalId: "m-102", name: "102", roomType: "King", floor: "1", kind: "room" },
      { externalId: "m-201", name: "201", roomType: "Suite", floor: "2", kind: "room" },
      { externalId: "m-p1", name: "Parking 1", roomType: "Parking", kind: "other" },
      { externalId: "m-x", name: "Lobby" },
    ]);
    expect(n).toBe(2);
    expect(f.units.find((u) => u.id === "u101")).toMatchObject({ pms_unit_id: "m-101", room_type: "King", floor: "1" });
    expect(f.units.find((u) => u.id === "u102")).toMatchObject({ room_type: "Queen", floor: "1" }); // keeps what people set
    expect(f.units.find((u) => u.name === "201")).toMatchObject({ pms_unit_id: "m-201", room_type: "Suite" });
    expect(f.units.map((u) => u.name)).not.toContain("Parking 1");
    expect(f.units.map((u) => u.name)).not.toContain("Lobby");
  });

  it("never re-links a room that's already linked to a different booking-system room", async () => {
    const f = fakeUnits([{ id: "u101", name: "101", pms_unit_id: "old", room_type: null, floor: null }]);
    expect(await linkRooms(f.sql, "p1", [{ externalId: "new", name: "101", kind: "room" }])).toBe(0);
    expect(f.units).toHaveLength(1);
    expect(f.units[0]!.pms_unit_id).toBe("old");
  });

  it("is safe to run again (nothing new the second time)", async () => {
    const f = fakeUnits([]);
    const rooms = [{ externalId: "m-1", name: "1", kind: "room" as const }];
    expect(await linkRooms(f.sql, "p1", rooms)).toBe(1);
    expect(await linkRooms(f.sql, "p1", rooms)).toBe(0);
    expect(f.units).toHaveLength(1);
  });
});
