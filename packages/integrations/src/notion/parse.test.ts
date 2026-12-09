import { describe, expect, it } from "vitest";
import { crawlPropertyDna, inferCodeKind, isCodeLabel, splitCodeValue, toReport } from "./parse";
import { createNotionStubAdapter, STUB_ROOT_PAGE_ID } from "./stub";
import { textContainsAccessCode } from "@bg/core";

describe("Notion Property DNA import (fake sample workspace)", async () => {
  const props = await crawlPropertyDna(createNotionStubAdapter(), STUB_ROOT_PAGE_ID);
  const lake = props.find((p) => p.name === "Sample Lake House")!;

  it("finds every property, including ones inside group pages, and skips the template", () => {
    expect(props.map((p) => p.name).sort()).toEqual(["Sample Dune Retreat", "Sample Harbor Loft", "Sample Lake House", "Sample Old Cabin"]);
    expect(props.find((p) => p.name === "Sample Harbor Loft")!.group).toBe("Sample Harbor Group");
  });

  it("marks archived (sold) properties", () => {
    expect(props.find((p) => p.name === "Sample Old Cabin")!.archived).toBe(true);
    expect(lake.archived).toBe(false);
  });

  it("maps Cheat Sheet and Property Information to basics", () => {
    expect(lake.basics).toMatchObject({
      address: "400 Sample Rd, Sampletown, MI 49000",
      max_occupancy: 10,
      bedrooms: 4,
      bathrooms: 2.5,
      floors: 2,
      square_feet: 2400,
      year_built: 1995,
      has_pool: true,
      has_hot_tub: true,
      trash_day: "Thursday",
      airbnb_url: "https://www.airbnb.example/rooms/lake",
      aliases: ["Sample Lake House Road"],
    });
    expect(lake.wifi).toEqual({ network: "Sample-lake", password: "sample-pass-lake" });
  });

  it("pulls every access code into the codes list", () => {
    const labels = lake.codes.map((c) => `${c.kind}:${c.value}`).sort();
    expect(labels).toEqual(["admin:0000", "closet:4321", "garage:5678#", "guest_door:1234", "guest_door:1234", "lockbox:9876"].sort());
    const guest = lake.codes.find((c) => c.label.startsWith("Guest Access"))!;
    expect(guest.location).toBe("smart lock, front door");
  });

  it("leaves no code behind in any section", () => {
    for (const p of props) {
      for (const s of p.sections) {
        expect(textContainsAccessCode(s.body)).toBe(false);
        for (const f of s.fields) expect(textContainsAccessCode(`${f.label}: ${f.value}`)).toBe(false);
      }
    }
  });

  it("skips owner and financial pages, and warns about empty or unknown ones", () => {
    expect(lake.skipped.map((s) => s.title)).toEqual(["Homeowner Info", "Owner Info", "Compliance & Insurance"]);
    expect(lake.sections.map((s) => s.key)).not.toContain("owner_info");
    expect(lake.warnings.join(" ")).toMatch(/Backup Access Key Code.*empty/);
    expect(lake.warnings.join(" ")).toMatch(/Neighbor Notes/);
    expect(JSON.stringify(lake)).not.toContain("Sample Bank");
  });

  it("builds sections with the right audience", () => {
    const cleaning = lake.sections.find((s) => s.key === "cleaning")!;
    expect(cleaning.audience).toBe("field");
    expect(cleaning.fields).toEqual([{ label: "Linen Location", value: "Upstairs closet" }]);
    expect(cleaning.body).toBe("Start the dishwasher before leaving.");
    expect(lake.sections.find((s) => s.key === "security")!.audience).toBe("managers");
    expect(lake.sections.find((s) => s.key === "emergency")!.fields.map((f) => f.label)).toContain("First Aid Kit");
  });

  it("the dry-run report never contains a code value", () => {
    const report = toReport(props, new Set(["dune-dna"]));
    const text = JSON.stringify(report);
    for (const v of ["1234", "4321", "5678", "9876", "0000"]) expect(text).not.toContain(v);
    expect(report.totals).toMatchObject({ properties: 4, new: 3, already_imported: 1, archived: 1 });
  });
});

describe("code helpers", () => {
  it("recognizes code labels but not zip codes", () => {
    expect(isCodeLabel("Guest Access Code")).toBe(true);
    expect(isCodeLabel("Garage PIN")).toBe(true);
    expect(isCodeLabel("Zip code")).toBe(false);
  });
  it("splits value and location", () => {
    expect(splitCodeValue("5870 (Yale lock, front door)")).toEqual({ value: "5870", location: "Yale lock, front door" });
    expect(splitCodeValue("ABCD-12")).toEqual({ value: "ABCD-12", location: "" });
  });
  it("infers kinds", () => {
    expect(inferCodeKind("Admin Access Code")).toBe("admin");
    expect(inferCodeKind("Cleaner Closet")).toBe("closet");
    expect(inferCodeKind("Back porch lockbox")).toBe("lockbox");
  });
});
