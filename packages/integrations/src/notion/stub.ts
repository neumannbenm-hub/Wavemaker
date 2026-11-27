/**
 * Stub mode: a FAKE Notion workspace shaped like Book and Gather's
 * "Property Management Properties" area. Every name, address and code here is
 * made up. Lets the import be built and tested before Notion is connected.
 */
import type { AdapterCapabilities, HealthResult } from "../types";
import type { NotionAdapter, NotionDoc } from "./types";

export const STUB_ROOT_PAGE_ID = "stub-root";

const kv = (label: string, value: string) => ({ type: "text" as const, text: `${label}: ${value}` });
const page = (id: string, title: string) => ({ type: "child_page" as const, id, title });
const table = (rows: string[][], headerRow = false) => ({ type: "table" as const, rows, headerRow });

function dna(prefix: string, name: string, opts: { pool: boolean; archived?: boolean }): NotionDoc[] {
  const title = `${opts.archived ? "[ARCHIVED - SOLD Nov 2026] " : ""}${name} - Property DNA`;
  return [
    {
      id: `${prefix}-dna`,
      title,
      items: [
        { type: "text", text: "Built from sample CSV." },
        { type: "text", text: "Cheat Sheet", heading: true },
        table([
          ["Direct Booking Link", `[bookngather.example/${prefix}](https://bookngather.example/property/${prefix}/)`],
          ["Airbnb URL", `[Airbnb listing](https://www.airbnb.example/rooms/${prefix})`],
          ["Property Address", `${prefix.length * 100} Sample Rd, Sampletown, MI 49000`],
          ["Max Occupancy", "10"],
          ["Pool (Yes/No)", opts.pool ? "Yes — heated" : "No"],
          ["Hot Tub (Yes/No)", "Yes"],
          ["Admin Access Code", "0000"],
          ["WiFi Name / Password", `Sample-${prefix} / sample-pass-${prefix}`],
          ["Local Emergency — Police", "555-0100"],
          ["Local Emergency — Fire", "555-0101"],
          ["Trash Pickup Day", "Thursday"],
          ["Photo Link", `[Listing photos](https://photos.example/${prefix})`],
        ]),
        { type: "text", text: "Emergency Information", heading: true },
        table([["Item", "Value"], ["First Aid Kit Location", "Hall closet"], ["Fire Extinguisher Location", "Under kitchen sink"], ["Electrical Shut Off Location", "Basement"]], true),
        page(`${prefix}-info`, "Property Information"),
        page(`${prefix}-homeowner`, "Homeowner Info"),
        page(`${prefix}-owner`, "Owner Info"),
        page(`${prefix}-codes`, "Codes"),
        page(`${prefix}-compliance`, "Compliance & Insurance"),
        page(`${prefix}-security`, "Security"),
        page(`${prefix}-cleaning`, "Cleaning"),
        page(`${prefix}-amenities`, "Amenities"),
        ...(opts.pool ? [page(`${prefix}-pool`, "Pool Info")] : []),
        page(`${prefix}-mystery`, "Neighbor Notes"),
      ],
    },
    {
      id: `${prefix}-info`,
      title: "Property Information",
      items: [
        kv("Property Alias Name #1", `${name} Road`),
        kv("Property Alias Name #2", ""),
        kv("Bedroom/Beds/Bathroom", "4 bedrooms / 5 beds / 2.5 bathrooms. Bedroom 1: 1 king"),
        kv("Guest Capacity", "10 guests"),
        kv("Number of Floors", "2"),
        kv("Square Footage of Property", "2400"),
        kv("Year Built", "1995"),
        kv("Parking Spaces", "4"),
        kv("Min/Max Night Restrictions", "2–14 nights"),
        kv("HOA", "N/A"),
        kv("Guest Access Code", "1234 (smart lock, front door)"),
        kv("Backup Access Key Location", "Back porch lockbox"),
        kv("Backup Access Key Code", ""),
      ],
    },
    { id: `${prefix}-homeowner`, title: "Homeowner Info", items: [kv("Homeowner", "Sample Owner Person"), kv("Phone", "555-0199")] },
    { id: `${prefix}-owner`, title: "Owner Info", items: [kv("Bank", "Sample Bank")] },
    { id: `${prefix}-compliance`, title: "Compliance & Insurance", items: [kv("Policy", "SAMPLE-POLICY")] },
    {
      id: `${prefix}-codes`,
      title: "Codes",
      items: [kv("Front Door", "1234"), kv("Garage Keypad", "5678#"), kv("Cleaner Closet", "4321"), kv("Gate", "")],
    },
    { id: `${prefix}-security`, title: "Security", items: [kv("Cameras", "Front porch doorbell camera only"), kv("Alarm", "None")] },
    {
      id: `${prefix}-cleaning`,
      title: "Cleaning",
      items: [kv("Linen Location", "Upstairs closet"), { type: "text", text: "Start the dishwasher before leaving." }, { type: "text", text: "Lockbox code for supplies is 9876" }],
    },
    { id: `${prefix}-amenities`, title: "Amenities", items: [kv("Grill", "Gas, propane in garage"), kv("Games", "Board games in den")] },
    { id: `${prefix}-pool`, title: "Pool Info", items: [kv("Heated", "Yes"), kv("Season", "May–September")] },
    { id: `${prefix}-mystery`, title: "Neighbor Notes", items: [{ type: "text", text: "Friendly neighbors to the north." }] },
  ];
}

const DOCS: NotionDoc[] = [
  {
    id: STUB_ROOT_PAGE_ID,
    title: "Property Management Properties",
    items: [
      page("lake-dna", "Sample Lake House - Property DNA"),
      page("dune-dna", "Sample Dune Retreat - Property DNA"),
      page("old-dna", "[ARCHIVED - SOLD Nov 2026] Sample Old Cabin - Property DNA"),
      page("tmpl", "BNG Properties DNA - Template"),
      page("harbor-group", "Sample Harbor Group"),
    ],
  },
  { id: "tmpl", title: "BNG Properties DNA - Template", items: [] },
  { id: "harbor-group", title: "Sample Harbor Group", items: [page("harbor-dna", "Sample Harbor Loft - Property DNA")] },
  ...dna("lake", "Sample Lake House", { pool: true }),
  ...dna("dune", "Sample Dune Retreat", { pool: false }),
  ...dna("old", "Sample Old Cabin", { pool: false, archived: true }),
  ...dna("harbor", "Sample Harbor Loft", { pool: false }),
];

export function createNotionStubAdapter(docs: NotionDoc[] = DOCS): NotionAdapter {
  const byId = new Map(docs.map((d) => [d.id, d]));
  return {
    async getDoc(pageId: string) {
      const d = byId.get(pageId);
      if (!d) throw new Error(`Stub Notion page not found: ${pageId}`);
      return structuredClone(d);
    },
    async healthCheck(): Promise<HealthResult> {
      return { status: "healthy", message: "Stub mode (fake sample data)", checkedAt: new Date().toISOString() };
    },
    capabilities(): AdapterCapabilities {
      return { mode: "stub", reads: ["getDoc"], writes: [] };
    },
  };
}
