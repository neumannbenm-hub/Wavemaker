import { describe, expect, it } from "vitest";
import { BASIC_FIELDS, missingInfo, parseBasic } from "./property-fields";

const field = (key: string) => BASIC_FIELDS.find((f) => f.key === key)!;

describe("property basics", () => {
  it("parses typed values", () => {
    expect(parseBasic(field("bedrooms"), "4")).toBe(4);
    expect(parseBasic(field("bathrooms"), "2.5")).toBe(2.5);
    expect(parseBasic(field("has_pool"), "yes")).toBe(true);
    expect(parseBasic(field("has_pool"), "")).toBe(null);
    expect(parseBasic(field("default_checkin_time"), "16:00")).toBe("16:00");
    expect(() => parseBasic(field("airbnb_url"), "javascript:alert(1)")).toThrow();
    expect(() => parseBasic(field("bedrooms"), "lots")).toThrow();
  });

  it("lists missing information", () => {
    const missing = missingInfo({ address: "1 Sample St", bedrooms: 3 }, [
      { title: "Cleaning", fields: [{ label: "Supplies", value: "" }], body_md: "" },
      { title: "Pool", fields: [], body_md: "Heated" },
    ]);
    expect(missing).toContain("Bathrooms");
    expect(missing).toContain("Cleaning section");
    expect(missing).not.toContain("Address");
    expect(missing).not.toContain("Pool section");
  });
});
