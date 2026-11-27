/**
 * OwnerRez stub mode: FAKE listings and bookings so scheduling works before
 * OwnerRez is connected. Bookings are generated relative to today, so the
 * calendar always has something to show. Nothing here is real.
 *
 * `overrides` lets the Owner simulate a changed or cancelled booking from the
 * health panel (stub mode only), to see turnovers update.
 */
import { isoDay, type PmsListing, type PmsReservation } from "../pms";
import type { AdapterCapabilities, HealthResult } from "../types";
import type { OwnerRezAdapter } from "./adapter";

export type StubOverrides = Record<string, { checkOut?: string; status?: PmsReservation["status"] }>;

export const OWNERREZ_STUB_LISTINGS: PmsListing[] = [
  { externalId: "OR-1001", name: "Sample Lakeview Cottage", active: true },
  { externalId: "OR-1002", name: "Sample Dune House", active: true },
  { externalId: "OR-1003", name: "Sample Orchard Cabin", active: false },
  { externalId: "OR-1004", name: "Sample Bayview Cottage", active: true },
];

const STAYS = [3, 2, 4, 3, 5, 2, 3, 4];
const GAPS = [0, 1, 0, 2, 0, 1, 0, 0];

export function stubOwnerRezReservations(today: Date): PmsReservation[] {
  const out: PmsReservation[] = [];
  OWNERREZ_STUB_LISTINGS.filter((l) => l.active).forEach((listing, li) => {
    let day = -2 + li; // stagger properties
    for (let i = 0; i < STAYS.length; i++) {
      const nights = STAYS[(i + li) % STAYS.length]!;
      const ci = isoDay(today, day);
      const co = isoDay(today, day + nights);
      out.push({
        externalId: `${listing.externalId}-B${i + 1}`,
        propertyExternalId: listing.externalId,
        checkIn: ci,
        checkOut: co,
        // One early check-in at the Dune House makes a too-short turnover window.
        checkInTime: listing.externalId === "OR-1002" && i === 2 ? "12:00" : null,
        checkOutTime: null,
        status: "booked",
        guestName: `Sample Guest ${li + 1}${String.fromCharCode(65 + i)}`,
        guestCount: 2 + ((i + li) % 5),
        updatedAt: isoDay(today, -1) + "T12:00:00Z",
      });
      day += nights + GAPS[(i + li) % GAPS.length]!;
    }
  });
  return out;
}

export function createOwnerRezStubAdapter(opts: { today?: Date; overrides?: StubOverrides } = {}): OwnerRezAdapter {
  return {
    async listProperties() {
      return structuredClone(OWNERREZ_STUB_LISTINGS);
    },
    async listReservationsChangedSince() {
      const overrides = opts.overrides ?? {};
      return stubOwnerRezReservations(opts.today ?? new Date()).map((r) => {
        const o = overrides[r.externalId];
        return o ? { ...r, ...(o.checkOut ? { checkOut: o.checkOut } : {}), ...(o.status ? { status: o.status } : {}), updatedAt: new Date().toISOString() } : r;
      });
    },
    async healthCheck(): Promise<HealthResult> {
      return { status: "healthy", message: "Stub mode (fake sample data)", checkedAt: new Date().toISOString() };
    },
    capabilities(): AdapterCapabilities {
      return { mode: "stub", reads: ["listProperties", "listReservationsChangedSince"], writes: [] };
    },
  };
}
