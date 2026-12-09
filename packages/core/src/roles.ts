/**
 * Roles. Must match the `app_role` enum in supabase/migrations.
 * A person can hold different roles at different properties (memberships).
 */
export const ROLES = [
  "owner",
  "gm",
  "hk_lead",
  "cleaner",
  "maintenance",
  "contractor",
  "hotel_staff",
] as const;

export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner / Admin",
  gm: "GM / Operations",
  hk_lead: "Housekeeping lead",
  cleaner: "Cleaner",
  maintenance: "Maintenance tech",
  contractor: "Contractor",
  hotel_staff: "Hotel staff",
};

/** Roles whose holders must use MFA (plus anyone with all-property access). */
export const MFA_REQUIRED_ROLES: ReadonlySet<Role> = new Set(["owner"]);
