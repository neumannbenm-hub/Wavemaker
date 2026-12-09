import type { PmsListing, PmsReservation, ReservationSource } from "../pms";

/**
 * OwnerRez adapter (hard rule 1: strictly read-only, in every mode).
 *
 * This interface deliberately has NO write methods. Do not add any.
 * A unit test fails the build if a method here doesn't start with a read
 * verb, and a CI guard plus a Claude Code hook block OwnerRez writes.
 */
export type OwnerRezProperty = PmsListing;
export type OwnerRezReservation = PmsReservation;

/** Owner blocks come back as reservations with status "blocked". */
export interface OwnerRezAdapter extends ReservationSource {
  listProperties(): Promise<OwnerRezProperty[]>;
  listReservationsChangedSince(sinceIso: string): Promise<OwnerRezReservation[]>;
}

/** The complete list of OwnerRez adapter methods. Read verbs only. */
export const OWNERREZ_ADAPTER_METHODS = [
  "listProperties",
  "listReservationsChangedSince",
  "healthCheck",
  "capabilities",
] as const satisfies readonly (keyof OwnerRezAdapter)[];
