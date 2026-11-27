/**
 * Turns Book and Gather "Property DNA" pages from Notion into app records.
 *
 * - Cheat Sheet / Property Information labels become property basics.
 * - Each sub-page becomes an information section (Cleaning, Amenities, ...).
 * - Every access code (Codes pages, "... Access Code" fields, and codes
 *   mentioned in text) is pulled out into the encrypted codes list and
 *   removed from the section text (hard rule 3).
 * - Owner Info, Homeowner Info, Revenue & Distribution and Compliance &
 *   Insurance are skipped (Ben, 2026-11-27): they stay in Notion.
 */
import { textContainsAccessCode } from "@bg/core";
import type { NotionAdapter, NotionDoc, NotionItem } from "./types";

export type CodeKind =
  | "guest_door" | "admin" | "lockbox" | "keybox" | "garage" | "gate" | "backup_key" | "closet" | "smart_lock" | "other";

export interface ParsedCode { kind: CodeKind; label: string; location: string; value: string }
export interface ParsedField { label: string; value: string }
export interface ParsedSection { key: string; title: string; audience: "field" | "managers"; fields: ParsedField[]; body: string }
export type BasicValue = string | number | boolean | string[];

export interface ParsedProperty {
  notionPageId: string;
  name: string;
  archived: boolean;
  group: string | null;
  basics: Record<string, BasicValue>;
  sections: ParsedSection[];
  codes: ParsedCode[];
  wifi: { network: string; password: string } | null;
  skipped: { title: string; reason: string }[];
  warnings: string[];
}

const SKIP_SECTIONS: Record<string, string> = {
  "homeowner info": "Owner details stay in Notion for now (Ben's decision).",
  "owner info": "Owner details stay in Notion for now (Ben's decision).",
  "revenue & distribution": "Financial details stay in Notion for now (Ben's decision).",
  "compliance & insurance": "Compliance and insurance stay in Notion for now (Ben's decision).",
};

const SECTION_MAP: { match: (t: string) => boolean; key: string; title: string; audience: "field" | "managers" }[] = [
  { match: (t) => t === "property information", key: "property_information", title: "Property Information", audience: "managers" },
  { match: (t) => t === "security", key: "security", title: "Security", audience: "managers" },
  { match: (t) => t === "welcome book", key: "welcome_book", title: "Welcome Book", audience: "field" },
  { match: (t) => t.startsWith("guest-facing polic") || t.startsWith("guest facing polic"), key: "guest_policies", title: "Guest-Facing Policies", audience: "field" },
  { match: (t) => t === "cleaning", key: "cleaning", title: "Cleaning", audience: "field" },
  { match: (t) => t.startsWith("maintenance"), key: "maintenance", title: "Maintenance & Property Improvement", audience: "field" },
  { match: (t) => t.startsWith("utilities"), key: "utilities", title: "Utilities, Internet & Landscaping", audience: "field" },
  { match: (t) => t === "amenities", key: "amenities", title: "Amenities", audience: "field" },
  { match: (t) => t.startsWith("pool"), key: "pool", title: "Pool", audience: "field" },
  { match: (t) => t.startsWith("hot tub"), key: "hot_tub", title: "Hot Tub", audience: "field" },
  { match: (t) => t.startsWith("major appliance") || t === "appliances", key: "appliances", title: "Major Appliances", audience: "field" },
];

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const isBlank = (v: string) => /^(|n\/a|na|none|-|—|tbd)$/i.test(v.trim());
const slug = (s: string) => norm(s).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);

const CODE_LABEL = /\b(code|codes|pin|combo|combination|passcode)\b/i;
const NOT_CODE_LABEL = /\b(zip|postal|area|qr|promo|discount|dress|conduct|source|tax|property code|booking code)\b/i;

export function isCodeLabel(label: string): boolean {
  return CODE_LABEL.test(label) && !NOT_CODE_LABEL.test(label);
}

export function inferCodeKind(label: string): CodeKind {
  const l = label.toLowerCase();
  if (/closet|cleaner/.test(l)) return "closet";
  if (/admin|master|owner/.test(l)) return "admin";
  if (/lock ?box/.test(l)) return "lockbox";
  if (/key ?box/.test(l)) return "keybox";
  if (/garage/.test(l)) return "garage";
  if (/gate/.test(l)) return "gate";
  if (/backup|spare/.test(l)) return "backup_key";
  if (/smart ?lock|yale|schlage|august/.test(l)) return "smart_lock";
  if (/guest|front|door|entry|access/.test(l)) return "guest_door";
  return "other";
}

/** "5870 (Yale lock, front door)" -> code 5870, location "Yale lock, front door". */
export function splitCodeValue(value: string): { value: string; location: string } {
  const m = value.trim().match(/^([#*]?[0-9][0-9*#]{2,11})(?=\s|\(|,|$)\s*(?:\(([^)]*)\))?\s*[-–,]?\s*(.*)$/);
  if (m) return { value: m[1]!, location: (m[2] ?? m[3] ?? "").trim() };
  return { value: value.trim(), location: "" };
}

/** Pull a code out of free text like "Lockbox code for supplies is 9876". */
function codeFromText(text: string): ParsedCode | null {
  const m = text.match(/^(.*?)(?:\s+is|:)?\s*(#?[0-9][0-9*#]{2,11})\b/);
  if (!m) return null;
  const label = m[1]!.replace(/\b(code|is|the)\b/gi, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Code from notes";
  return { kind: inferCodeKind(text), label: capitalize(label), location: "", value: m[2]! };
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function extractUrl(v: string): string | null {
  const md = v.match(/\]\((https?:\/\/[^)\s]+)\)/);
  if (md) return md[1]!;
  const bare = v.match(/https?:\/\/[^\s)\]]+/);
  return bare ? bare[0] : null;
}

const firstInt = (v: string) => {
  const m = v.replace(/,/g, "").match(/\d+/);
  return m ? Number.parseInt(m[0], 10) : null;
};

/** Split an item list into label/value pairs and plain text lines. */
function itemsToPairs(items: NotionItem[]): { pairs: ParsedField[]; lines: string[] } {
  const pairs: ParsedField[] = [];
  const lines: string[] = [];
  for (const it of items) {
    if (it.type === "text") {
      if (it.heading) continue;
      const m = it.text.match(/^([^:]{1,80}):\s*(.*)$/s);
      if (m && !/^https?$/i.test(m[1]!.trim())) pairs.push({ label: m[1]!.trim(), value: m[2]!.trim() });
      else lines.push(it.text.trim());
    } else if (it.type === "table") {
      const rows = it.headerRow ? it.rows.slice(1) : it.rows;
      for (const r of rows) {
        if (r.length === 2) pairs.push({ label: r[0]!.trim(), value: r[1]!.trim() });
        else if (r.some((c) => c.trim())) lines.push(r.map((c) => c.trim()).join(" | "));
      }
    }
  }
  return { pairs, lines };
}

class Builder {
  basics: Record<string, BasicValue> = {};
  sections = new Map<string, ParsedSection>();
  codes: ParsedCode[] = [];
  wifi: { network: string; password: string } | null = null;
  warnings: string[] = [];

  section(key: string, title: string, audience: "field" | "managers"): ParsedSection {
    let s = this.sections.get(key);
    if (!s) {
      s = { key, title, audience, fields: [], body: "" };
      this.sections.set(key, s);
    }
    return s;
  }

  addCode(label: string, rawValue: string) {
    if (isBlank(rawValue)) {
      this.warnings.push(`"${label}" is empty in Notion, so no code was imported for it.`);
      return;
    }
    const { value, location } = splitCodeValue(rawValue);
    this.codes.push({ kind: inferCodeKind(label), label: label.replace(/\s*code$/i, "").trim() || label, location, value });
  }

  /** Try to place a label/value as a basic field. Returns true if used. */
  basic(label: string, value: string): boolean {
    const l = norm(label);
    if (isBlank(value) && !l.startsWith("property alias")) return /^(hoa|garage availability)/.test(l);
    const set = (k: string, v: BasicValue | null) => {
      if (v !== null && v !== "") this.basics[k] = v;
      return true;
    };
    if (l.startsWith("property alias")) {
      if (!isBlank(value)) this.basics.aliases = [...((this.basics.aliases as string[]) ?? []), value.trim()];
      return true;
    }
    if (l === "property address" || l === "address") return set("address", value.trim());
    if (l.startsWith("bedroom/beds/bath") || l.startsWith("bedrooms/beds")) {
      set("beds_summary", value.trim().slice(0, 300));
      const br = value.match(/(\d+)\s*bedrooms?/i);
      const ba = value.match(/([\d.]+)\s*bath/i);
      if (br) set("bedrooms", Number.parseInt(br[1]!, 10));
      if (ba) set("bathrooms", Number.parseFloat(ba[1]!));
      return true;
    }
    if (l === "max occupancy" || l === "guest capacity") return set("max_occupancy", firstInt(value));
    if (l === "number of floors" || l === "floors") return set("floors", firstInt(value));
    if (l.startsWith("square footage")) return set("square_feet", firstInt(value));
    if (l === "year built") return set("year_built", firstInt(value));
    if (l.startsWith("parking")) return set("parking", value.trim());
    if (l.startsWith("min/max night")) return set("min_max_nights", value.trim());
    if (l.startsWith("airbnb")) return set("airbnb_url", extractUrl(value));
    if (l.startsWith("vrbo")) return set("vrbo_url", extractUrl(value));
    if (l.startsWith("direct booking")) return set("direct_booking_url", extractUrl(value));
    if (l === "photo link" || l === "photograph link" || l === "photos") return set("photos_url", extractUrl(value));
    if (l.startsWith("pool")) return set("has_pool", /^yes/i.test(value.trim()));
    if (l.startsWith("hot tub")) return set("has_hot_tub", /^yes/i.test(value.trim()));
    if (l.startsWith("trash")) return set("trash_day", value.trim());
    if (l === "pets") return set("pets", value.trim());
    if (l.startsWith("wifi name / password") || l === "wifi") {
      const [network, ...rest] = value.split(" / ");
      this.wifi = { network: network!.trim(), password: rest.join(" / ").trim() };
      return true;
    }
    if (l === "wifi name" || l === "wifi network") {
      this.wifi = { network: value.trim(), password: this.wifi?.password ?? "" };
      return true;
    }
    if (l === "wifi password") {
      this.wifi = { network: this.wifi?.network ?? "", password: value.trim() };
      return true;
    }
    if (l.startsWith("local emergency") || l.startsWith("emergency contacts") || l.startsWith("property manager (emergency") || l === "backup contact") {
      const name = label.split(/[—-]\s*/).slice(1).join(" ").trim() || label;
      this.section("emergency", "Emergency", "field").fields.push({ label: name, value: value.trim() });
      return true;
    }
    return false;
  }

  /** Put a pair into a section, pulling out any access code first. */
  place(section: ParsedSection, label: string, value: string) {
    if (isCodeLabel(label)) return this.addCode(label, value);
    if (textContainsAccessCode(`${label}: ${value}`)) {
      const c = codeFromText(`${label}: ${value}`);
      if (c) this.codes.push(c);
      return;
    }
    if (!isBlank(value)) section.fields.push({ label, value });
  }

  placeLine(section: ParsedSection, line: string) {
    if (textContainsAccessCode(line)) {
      const c = codeFromText(line);
      if (c) this.codes.push(c);
      return;
    }
    section.body = section.body ? `${section.body}\n${line}` : line;
  }
}

export function parsePropertyDoc(root: NotionDoc, children: Map<string, NotionDoc>, group: string | null): ParsedProperty {
  const archived = /^\s*\[archived/i.test(root.title);
  const name = root.title.replace(/^\s*\[[^\]]*\]\s*/, "").replace(/\s*-\s*property dna\s*$/i, "").trim();
  const b = new Builder();
  const skipped: { title: string; reason: string }[] = [];

  // Cheat Sheet and Emergency tables on the main page.
  const top = itemsToPairs(root.items);
  for (const { label, value } of top.pairs) {
    const l = norm(label);
    if (isCodeLabel(label)) b.addCode(label, value);
    else if (b.basic(label, value)) continue;
    else if (/location$/.test(l) || /first aid|extinguisher|shut ?off/.test(l)) {
      b.section("emergency", "Emergency", "field").fields.push({ label: label.replace(/\s*location$/i, ""), value });
    } else b.place(b.section("property_information", "Property Information", "managers"), label, value);
  }

  for (const it of root.items) {
    if (it.type !== "child_page") continue;
    const t = norm(it.title);
    const doc = children.get(it.id);
    if (SKIP_SECTIONS[t]) {
      skipped.push({ title: it.title, reason: SKIP_SECTIONS[t]! });
      continue;
    }
    if (!doc) {
      b.warnings.push(`Could not read the "${it.title}" page.`);
      continue;
    }
    const { pairs, lines } = itemsToPairs(doc.items);
    if (t === "codes" || t === "access codes") {
      for (const p of pairs) b.addCode(p.label, p.value);
      for (const line of lines) {
        const c = codeFromText(line);
        if (c) b.codes.push(c);
      }
      continue;
    }
    const mapped = SECTION_MAP.find((m) => m.match(t));
    const section = mapped
      ? b.section(mapped.key, mapped.title, mapped.audience)
      : b.section(`notion_${slug(it.title)}`, it.title, "managers");
    if (!mapped) b.warnings.push(`"${it.title}" was imported as a managers-only section. Check where it belongs.`);
    for (const p of pairs) {
      if (mapped?.key === "property_information" && b.basic(p.label, p.value)) continue;
      b.place(section, p.label, p.value);
    }
    for (const line of lines) b.placeLine(section, line);
  }

  return {
    notionPageId: root.id,
    name,
    archived,
    group,
    basics: b.basics,
    sections: [...b.sections.values()],
    codes: b.codes,
    wifi: b.wifi && (b.wifi.network || b.wifi.password) ? b.wifi : null,
    skipped,
    warnings: b.warnings,
  };
}

const isDnaTitle = (t: string) => /property dna\s*$/i.test(t) && !/template/i.test(t);

/** Walk the root page (and group pages under it) and read every Property DNA page. */
export async function crawlPropertyDna(adapter: NotionAdapter, rootPageId: string): Promise<ParsedProperty[]> {
  const root = await adapter.getDoc(rootPageId);
  const targets: { id: string; group: string | null }[] = [];
  for (const it of root.items) {
    if (it.type !== "child_page" || /template|form/i.test(it.title)) continue;
    if (isDnaTitle(it.title)) targets.push({ id: it.id, group: null });
    else {
      const g = await adapter.getDoc(it.id);
      for (const c of g.items) if (c.type === "child_page" && isDnaTitle(c.title)) targets.push({ id: c.id, group: it.title.trim() });
    }
  }
  const out: ParsedProperty[] = [];
  for (const t of targets) {
    const doc = await adapter.getDoc(t.id);
    const children = new Map<string, NotionDoc>();
    for (const it of doc.items) {
      if (it.type === "child_page" && !SKIP_SECTIONS[norm(it.title)]) {
        try {
          children.set(it.id, await adapter.getDoc(it.id));
        } catch {
          // reported as a warning by the parser
        }
      }
    }
    out.push(parsePropertyDoc(doc, children, t.group));
  }
  return out;
}

/** The dry-run report: everything the import would do, with code values masked. */
export function toReport(props: ParsedProperty[], existingNotionIds: Set<string>) {
  return {
    generated_at: new Date().toISOString(),
    totals: {
      properties: props.length,
      new: props.filter((p) => !existingNotionIds.has(p.notionPageId)).length,
      already_imported: props.filter((p) => existingNotionIds.has(p.notionPageId)).length,
      archived: props.filter((p) => p.archived).length,
      codes: props.reduce((n, p) => n + p.codes.length, 0),
    },
    properties: props.map((p) => ({
      notion_page_id: p.notionPageId,
      name: p.name,
      group: p.group,
      archived: p.archived,
      action: existingNotionIds.has(p.notionPageId) ? "skip_already_imported" : "create",
      basics: Object.keys(p.basics),
      sections: p.sections.map((s) => ({ title: s.title, audience: s.audience, fields: s.fields.length, has_notes: s.body.length > 0 })),
      codes: p.codes.map((c) => ({ label: c.label, kind: c.kind, location: c.location, masked: "•".repeat(Math.min(6, Math.max(4, c.value.length))) })),
      wifi: Boolean(p.wifi),
      skipped: p.skipped,
      warnings: p.warnings,
    })),
  };
}
