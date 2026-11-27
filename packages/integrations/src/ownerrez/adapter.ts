import type { BaseAdapter } from "../types";

/**
 * OwnerRez adapter (hard rule 1: strictly read-only, in every mode).
 *
 * This interface deliberately has NO write methods. Do not add any.
 * A unit test fails the build if a method here doesn't start with a read
 * verb, and a CI guard plus a Claude Code hook block OwnerRez writes.
 */
export interface OwnerRezProperty {
  externalId: string;
  name: string;
  active: boolean;
}

export interface OwnerRezReservation {
  externalId: string;
  propertyExternalId: string;
  checkIn: string; // ISO date
  checkOut: string; // ISO date
  status: "booked" | "canceled" | "tentative" | "blocked";
  guestName: string | null;
  guestCount: number | null;
  updatedAt: string;
}

export interface OwnerRezBlock {
  externalId: string;
  propertyExternalId: string;
  start: string;
  end: string;
}

export interface OwnerRezAdapter extends BaseAdapter {
  listProperties(): Promise<OwnerRezProperty[]>;
  listReservationsChangedSince(sinceIso: string): Promise<OwnerRezReservation[]>;
  listBlocks(propertyExternalId: string): Promise<OwnerRezBlock[]>;
}

/** The complete list of OwnerRez adapter methods. Read verbs only. */
export const OWNERREZ_ADAPTER_METHODS = [
  "listProperties",
  "listReservationsChangedSince",
  "listBlocks",
  "healthCheck",
  "capabilities",
] as const satisfies readonly (keyof OwnerRezAdapter)[];
