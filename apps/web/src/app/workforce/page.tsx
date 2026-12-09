import Link from "next/link";
import { localDate } from "@bg/core";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, EmptyState, PageHeader, StatTile } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { recalculate } from "./actions";

const TZ = "America/New_York";
const hrs = (m: number) => `${Math.round((m / 60) * 10) / 10}`;
const dayLabel = (d: string, opts: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });

interface ByProperty { property_id: string; name: string; minutes: number; jobs: number; departures: number; stayovers: number }

export default async function CoveragePage() {
  await requireManager();
  const supabase = await createSupabaseServerClient();
  const today = localDate(new Date(), TZ);
  const [{ data: days }, { count: hiring }] = await Promise.all([
    supabase.from("coverage_days").select("id, day, demand_minutes, available_minutes, capacity_minutes, gap_minutes, is_gap, skills, by_property, decision_id, computed_at, property_groups(id, name)")
      .gte("day", today).order("day").limit(500),
    supabase.from("hiring_needs").select("id", { count: "exact", head: true }).eq("status", "suggested"),
  ]);
  const rows = days ?? [];
  const dates = [...new Set(rows.map((r) => r.day))].sort();
  const groups = new Map<string, string>();
  for (const r of rows) {
    const g = Array.isArray(r.property_groups) ? r.property_groups[0] : r.property_groups;
    if (g) groups.set(g.id, g.name);
  }
  const cell = (gid: string, d: string) => rows.find((r) => r.day === d && (Array.isArray(r.property_groups) ? r.property_groups[0]?.id : r.property_groups?.id) === gid);
  const week = dates.slice(0, 7);
  const inWeek = rows.filter((r) => week.includes(r.day));
  const demand7 = inWeek.reduce((a, r) => a + r.demand_minutes, 0);
  const avail7 = inWeek.reduce((a, r) => a + r.capacity_minutes, 0);
  const gapDays = rows.filter((r) => r.is_gap).length;
  const computed = rows.reduce<string | null>((a, r) => (!a || r.computed_at > a ? r.computed_at : a), null);

  // Forecast by property for the next 7 days.
  const props = new Map<string, { name: string; byDay: Record<string, ByProperty> }>();
  for (const r of inWeek) {
    for (const p of (r.by_property as unknown as ByProperty[]) ?? []) {
      const e = props.get(p.property_id) ?? { name: p.name, byDay: {} };
      e.byDay[r.day] = p;
      props.set(p.property_id, e);
    }
  }

  return (
    <>
      <PageHeader title="Coverage" eyebrow="Workforce"
        description="Forecast work vs the hours your team is available, for the next two weeks."
        actions={<ActionForm action={recalculate} submitLabel="Recalculate now" className="!space-y-0" />} />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Work, next 7 days" value={`${hrs(demand7)} h`} hint="forecast" testId="forecast-hours" />
        <StatTile label="Schedulable, next 7 days" value={`${hrs(avail7)} h`} hint="available × utilization target" />
        <StatTile label="Short-staffed days" value={gapDays} tone={gapDays ? "bad" : "good"} hint="next 2 weeks, all areas" testId="gap-days" />
        <StatTile label="Hiring suggestions" value={hiring ?? 0} tone={hiring ? "warn" : "default"} href="/workforce/hiring" />
      </div>

      {rows.length === 0 ? (
        <EmptyState title="No forecast yet">Press Recalculate now. The worker also recalculates every hour and after each booking sync.</EmptyState>
      ) : (
        <Card title="Work vs available hours" description="Hours needed / hours schedulable, per area per day. Red days are short-staffed and have a decision on the schedule." padded={false}>
          <div className="overflow-x-auto border-t border-line">
            <table className="data min-w-[900px]" data-testid="coverage-grid">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10">Area</th>
                  {dates.map((d) => <th key={d} className="text-center">{dayLabel(d, { weekday: "short" })}<br />{dayLabel(d, { month: "short", day: "numeric" })}</th>)}
                </tr>
              </thead>
              <tbody>
                {[...groups.entries()].map(([gid, name]) => (
                  <tr key={gid} data-testid={`coverage-row-${name}`}>
                    <th className="sticky left-0 z-10 bg-card text-sm normal-case tracking-normal text-fg">{name}</th>
                    {dates.map((d) => {
                      const c = cell(gid, d);
                      if (!c || c.demand_minutes === 0) return <td key={d} className="text-center text-xs text-muted">—</td>;
                      const body = (
                        <span className="block leading-tight">
                          <span className="font-semibold">{hrs(c.demand_minutes)}</span>
                          <span className="text-muted"> / {hrs(c.capacity_minutes)}</span>
                        </span>
                      );
                      return (
                        <td key={d} className={`text-center text-[13px] ${c.is_gap ? "bg-danger-soft text-danger" : "bg-good-soft/60"}`} data-gap={c.is_gap ? "yes" : "no"}>
                          {c.is_gap ? <Link href={`/workforce/gap/${c.id}`} className="block font-semibold" title={`Short by ${hrs(c.gap_minutes)} h`}>{body}<span className="text-[10px] uppercase">short {hrs(c.gap_minutes)} h</span></Link> : body}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-5 py-3 text-xs text-muted">
            {computed ? `Calculated ${new Date(computed).toLocaleString("en-US", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" })}. ` : ""}
            Work = scheduled jobs at their estimated minutes, plus hotel rooms checking out or staying over × the standard minutes per room type.
            Available = each person&apos;s weekly availability minus approved time off, split between the areas they work in.
          </p>
        </Card>
      )}

      {props.size > 0 ? (
        <Card title="Forecast by property, next 7 days" description="Hours of work per property per day." className="mt-6" padded={false}>
          <div className="overflow-x-auto border-t border-line">
            <table className="data min-w-[700px]" data-testid="forecast-by-property">
              <thead>
                <tr><th>Property</th>{week.map((d) => <th key={d} className="text-right">{dayLabel(d, { weekday: "short", day: "numeric" })}</th>)}<th className="text-right">Total</th></tr>
              </thead>
              <tbody>
                {[...props.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, p]) => {
                  const total = week.reduce((a, d) => a + (p.byDay[d]?.minutes ?? 0), 0);
                  return (
                    <tr key={id}>
                      <td><Link className="link" href={`/properties/${id}`}>{p.name}</Link></td>
                      {week.map((d) => {
                        const x = p.byDay[d];
                        return <td key={d} className="text-right" title={x ? `${x.jobs} jobs, ${x.departures} checkouts, ${x.stayovers} stayovers` : ""}>{x ? hrs(x.minutes) : <span className="text-muted">—</span>}</td>;
                      })}
                      <td className="text-right font-semibold">{hrs(total)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
      <p className="mt-4 text-xs text-muted">
        <Badge>Settings</Badge> Minutes per room type are under <Link className="link" href="/workforce/standards">Standards</Link>; the utilization target and gap threshold are workforce settings.
      </p>
    </>
  );
}
