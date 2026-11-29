/** Stub mode for the hotel booking systems (Cloudbeds, Mews): FAKE rooms and stays. */
import { isoDay, type HotelRoomStatusWriter, type PmsListing, type PmsReservation, type ReservationSource } from "./pms";
import type { AdapterCapabilities, HealthResult } from "./types";

export function createHotelStubSource(system: "cloudbeds" | "mews", listing: PmsListing, today = new Date()): ReservationSource {
  const rooms = listing.rooms ?? [];
  return {
    async listProperties() {
      return [structuredClone(listing)];
    },
    async listReservationsChangedSince() {
      const out: PmsReservation[] = [];
      rooms.forEach((room, ri) => {
        let day = -1 + (ri % 3);
        for (let i = 0; i < 6; i++) {
          const nights = 1 + ((i + ri) % 3);
          out.push({
            externalId: `${system.toUpperCase()}-${room.externalId}-${i + 1}`,
            propertyExternalId: listing.externalId,
            roomExternalId: room.externalId,
            checkIn: isoDay(today, day),
            checkOut: isoDay(today, day + nights),
            status: "booked",
            guestName: `Sample Hotel Guest ${ri + 1}${String.fromCharCode(65 + i)}`,
            guestCount: 1 + ((i + ri) % 3),
            updatedAt: isoDay(today, -1) + "T12:00:00Z",
          });
          day += nights + (i % 2);
        }
      });
      return out;
    },
    async listRoomStatuses() {
      // Fake: the booking system's view of each room (a few differ from the app, as in real life).
      return rooms.map((r, i) => ({ roomExternalId: r.externalId, status: ["Dirty", "Clean", "Inspected", "Dirty"][i % 4]! }));
    },
    async healthCheck(): Promise<HealthResult> {
      return { status: "healthy", message: "Stub mode (fake sample data)", checkedAt: new Date().toISOString() };
    },
    capabilities(): AdapterCapabilities {
      return { mode: "stub", reads: ["listProperties", "listReservationsChangedSince"], writes: [] };
    },
  };
}

const rooms = (prefix: string) =>
  [101, 102, 103, 104, 201, 202, 203, 204].map((n) => ({ externalId: `${prefix}${n}`, name: String(n), roomType: n % 100 <= 2 ? "King" : "Double Queen" }));

export const CLOUDBEDS_STUB_LISTING: PmsListing = { externalId: "CB-HOTEL-A", name: "Sample Hotel A", active: true, rooms: rooms("") };
export const MEWS_STUB_LISTING: PmsListing = { externalId: "MEWS-HOTEL-B", name: "Sample Hotel B", active: true, rooms: rooms("B") };

/** Stub write-back: records the call and touches nothing (there is no real booking system). */
export function createHotelStubWriter(system: "cloudbeds" | "mews"): HotelRoomStatusWriter {
  return {
    async writeRoomStatus(roomExternalId, status) {
      return { ok: true, reference: `stub-${system}-${roomExternalId}-${status}-${Date.now()}`, stub: true };
    },
  };
}
