import type { BaseAdapter } from "./types";

/**
 * What every booking system (OwnerRez, Cloudbeds, Mews) gives us, in one shape.
 * Read-only: these adapters never change anything in the booking system.
 */
export interface PmsListing {
  externalId: string;
  name: string;
  active: boolean;
  /** Hotel rooms (Cloudbeds/Mews). Empty for rentals. */
  rooms?: {
    externalId: string; name: string; roomType?: string; floor?: string;
    /** "room" for guest rooms the app should clean; "other" for parking, meeting rooms and the like. Unknown when not set. */
    kind?: "room" | "other";
  }[];
}

export interface PmsReservation {
  externalId: string;
  propertyExternalId: string;
  roomExternalId?: string | null;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
  /** Per-booking times when the booking system has them, e.g. "10:00". */
  checkInTime?: string | null;
  checkOutTime?: string | null;
  status: "booked" | "canceled" | "tentative" | "blocked";
  guestName: string | null;
  guestCount: number | null;
  updatedAt: string; // ISO timestamp
}

export interface ReservationSource extends BaseAdapter {
  listProperties(): Promise<PmsListing[]>;
  listReservationsChangedSince(sinceIso: string): Promise<PmsReservation[]>;
  /** Hotels: the booking system's own housekeeping status per room (read-only mirror). */
  listRoomStatuses?(): Promise<{ roomExternalId: string; status: string }[]>;
}

/**
 * Hotels only (Cloudbeds, Mews): write one room's housekeeping status back.
 * Separate from ReservationSource on purpose: OwnerRez never gets this (hard rule 1),
 * and every call needs the connection's write switch plus an approved decision (hard rule 8).
 */
export interface HotelRoomStatusWriter {
  writeRoomStatus(roomExternalId: string, status: string): Promise<{ ok: boolean; reference: string; stub: boolean }>;
}

/** Shown on the health panel for a mode that isn't available yet. */
export function unsupportedSource(system: string, mode: string, message: string): ReservationSource {
  return {
    async listProperties() { throw new Error(message); },
    async listReservationsChangedSince() { throw new Error(message); },
    async healthCheck() { return { status: "not_configured", message, checkedAt: new Date().toISOString() }; },
    capabilities() { return { mode: mode as "stub", reads: [], writes: [] }; },
  };
}

/** YYYY-MM-DD for a date `days` from `base` (UTC calendar math). */
export function isoDay(base: Date, days: number): string {
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + days));
  return d.toISOString().slice(0, 10);
}
