import type { Tone } from "@/components/ui";

export const WO_STATUS: Record<string, string> = { open: "Open", in_progress: "In progress", waiting: "Waiting", done: "Done", cancelled: "Cancelled" };
export const ASSET_STATUS: Record<string, string> = { in_service: "Working", needs_repair: "Needs repair", out_of_service: "Out of service" };
export const ASSET_TONE: Record<string, Tone> = { in_service: "good", needs_repair: "warn", out_of_service: "bad" };
export const ASSET_KINDS = ["hvac", "plumbing", "electrical", "appliance", "pool", "elevator", "fire_safety", "furniture", "electronics", "exterior", "other"] as const;
export const KIND_LABEL: Record<string, string> = {
  hvac: "Heating & air", plumbing: "Plumbing", electrical: "Electrical", appliance: "Appliance", pool: "Pool / hot tub", elevator: "Elevator",
  fire_safety: "Fire & safety", furniture: "Furniture", electronics: "TV & electronics", exterior: "Exterior & grounds", other: "Other",
};
export const EVERY_UNIT: Record<string, [string, string]> = { day: ["day", "days"], week: ["week", "weeks"], month: ["month", "months"], year: ["year", "years"] };
export const every = (n: number, unit: string) => `Every ${n === 1 ? "" : `${n} `}${(EVERY_UNIT[unit] ?? [unit, unit])[n === 1 ? 0 : 1]}`;
export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
export const money = (n: number | string | null | undefined) => (n === null || n === undefined ? "—" : Number(n).toLocaleString("en-US", { style: "currency", currency: "USD" }));
export const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
