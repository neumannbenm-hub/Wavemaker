/**
 * Quality-control roll-ups: inspections grouped by attendant, inspector or room type.
 * Pure, so the numbers on the quality page are tested.
 */
export interface InspectionRow { score: number; passed: boolean; attendant: string | null; inspector: string | null; roomType: string | null }
export interface QcGroup { key: string; count: number; passed: number; passRate: number; avgScore: number }

export function rollUp(rows: InspectionRow[], by: "attendant" | "inspector" | "roomType", unknown = "Unknown"): QcGroup[] {
  const groups = new Map<string, InspectionRow[]>();
  for (const r of rows) {
    const k = r[by] ?? unknown;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.entries()]
    .map(([key, g]) => summarize(key, g))
    .sort((a, b) => a.passRate - b.passRate || a.avgScore - b.avgScore || a.key.localeCompare(b.key));
}

export function summarize(key: string, rows: InspectionRow[]): QcGroup {
  const passed = rows.filter((r) => r.passed).length;
  const total = rows.reduce((s, r) => s + Number(r.score), 0);
  return {
    key, count: rows.length, passed,
    passRate: rows.length ? Math.round((passed * 1000) / rows.length) / 10 : 0,
    avgScore: rows.length ? Math.round((total * 10) / rows.length) / 10 : 0,
  };
}
