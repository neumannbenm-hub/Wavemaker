/** The "Cheat Sheet" basics shown at the top of every property page. */
export type BasicFieldType = "text" | "int" | "decimal" | "bool" | "url" | "time";

export interface BasicField {
  key: string;
  label: string;
  type: BasicFieldType;
  /** Counted in the "missing information" checklist. */
  required?: boolean;
}

export const BASIC_FIELDS: BasicField[] = [
  { key: "address", label: "Address", type: "text", required: true },
  { key: "bedrooms", label: "Bedrooms", type: "int", required: true },
  { key: "bathrooms", label: "Bathrooms", type: "decimal", required: true },
  { key: "beds_summary", label: "Beds", type: "text" },
  { key: "max_occupancy", label: "Max occupancy", type: "int", required: true },
  { key: "floors", label: "Floors", type: "int" },
  { key: "square_feet", label: "Square feet", type: "int" },
  { key: "year_built", label: "Year built", type: "int" },
  { key: "default_checkin_time", label: "Check-in time", type: "time", required: true },
  { key: "default_checkout_time", label: "Check-out time", type: "time", required: true },
  { key: "turnover_minutes", label: "Turnover length (minutes)", type: "int", required: true },
  { key: "has_pool", label: "Pool", type: "bool" },
  { key: "has_hot_tub", label: "Hot tub", type: "bool" },
  { key: "pets", label: "Pets", type: "text" },
  { key: "parking", label: "Parking", type: "text" },
  { key: "trash_day", label: "Trash day", type: "text", required: true },
  { key: "min_max_nights", label: "Min / max nights", type: "text" },
  { key: "airbnb_url", label: "Airbnb listing", type: "url" },
  { key: "vrbo_url", label: "VRBO listing", type: "url" },
  { key: "direct_booking_url", label: "Direct booking", type: "url" },
  { key: "photos_url", label: "Photos", type: "url" },
];

export const CODE_KINDS = [
  ["guest_door", "Guest door"],
  ["admin", "Admin / master"],
  ["lockbox", "Lockbox"],
  ["keybox", "Keybox"],
  ["garage", "Garage"],
  ["gate", "Gate"],
  ["backup_key", "Backup key"],
  ["closet", "Cleaner closet"],
  ["smart_lock", "Smart lock"],
  ["other", "Other"],
] as const;

export type CodeKind = (typeof CODE_KINDS)[number][0];

export interface SectionField {
  label: string;
  value: string;
}

/** Blank basics and empty sections, for the "missing information" checklist. */
export function missingInfo(
  property: Record<string, unknown>,
  sections: { title: string; fields: SectionField[]; body_md: string }[],
): string[] {
  const missing = BASIC_FIELDS.filter((f) => f.required && (property[f.key] === null || property[f.key] === undefined || property[f.key] === "")).map(
    (f) => f.label,
  );
  for (const s of sections) {
    const hasContent = s.body_md.trim().length > 0 || s.fields.some((f) => f.value.trim().length > 0);
    if (!hasContent) missing.push(`${s.title} section`);
  }
  return missing;
}

/** Turn a submitted form value into the right type for a basic field. */
export function parseBasic(field: BasicField, raw: FormDataEntryValue | null): string | number | boolean | null {
  const v = typeof raw === "string" ? raw.trim() : "";
  if (field.type === "bool") return v === "yes" ? true : v === "no" ? false : null;
  if (v === "") return null;
  if (field.type === "int") {
    const n = Number.parseInt(v, 10);
    if (!Number.isFinite(n)) throw new Error(`${field.label} must be a whole number.`);
    return n;
  }
  if (field.type === "decimal") {
    const n = Number.parseFloat(v);
    if (!Number.isFinite(n)) throw new Error(`${field.label} must be a number.`);
    return n;
  }
  if (field.type === "url") {
    try {
      const u = new URL(v);
      if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
    } catch {
      throw new Error(`${field.label} must be a web link starting with https://`);
    }
  }
  if (field.type === "time" && !/^\d{1,2}:\d{2}$/.test(v)) throw new Error(`${field.label} must look like 16:00.`);
  return v;
}
