import { describe, expect, it } from "vitest";
import { rollUp, summarize, type InspectionRow } from "./quality";

const row = (score: number, passed: boolean, attendant: string | null, roomType: string | null = "King", inspector: string | null = "Sup"): InspectionRow =>
  ({ score, passed, attendant, inspector, roomType });

describe("quality roll-ups", () => {
  it("summarizes pass rate and average score", () => {
    expect(summarize("all", [row(100, true, "A"), row(77.8, false, "A"), row(95, true, "B")])).toEqual({ key: "all", count: 3, passed: 2, passRate: 66.7, avgScore: 90.9 });
  });
  it("is zero for no inspections", () => {
    expect(summarize("none", [])).toMatchObject({ count: 0, passRate: 0, avgScore: 0 });
  });
  it("groups by attendant, weakest first, with unknowns labelled", () => {
    const g = rollUp([row(100, true, "A"), row(60, false, "B"), row(100, true, "B"), row(90, true, null)], "attendant");
    expect(g.map((x) => [x.key, x.passRate])).toEqual([["B", 50], ["Unknown", 100], ["A", 100]]);
  });
  it("groups by room type", () => {
    const g = rollUp([row(80, false, "A", "King"), row(100, true, "A", "Double Queen")], "roomType");
    expect(g[0]).toMatchObject({ key: "King", count: 1, passRate: 0 });
  });
});
