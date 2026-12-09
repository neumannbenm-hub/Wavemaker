import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Button, Card, DataList, Notice, PageHeader, Segmented } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { loadHotelReport } from "@/lib/server/hotel-report";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fromNow } from "@/lib/when";

const RANGES = [7, 30] as const;
const money = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD" }));
const dash = (n: number | null, suffix = "") => (n === null ? "—" : `${n}${suffix}`);
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export default async function HotelReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ days?: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const wanted = (await searchParams).days;
  const days = RANGES.find((d) => String(d) === wanted) ?? 7;
  const supabase = await createSupabaseServerClient();
  const r = await loadHotelReport(supabase, id, days, fromNow(0));
  if (!r) notFound();

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}`, label: "Room board" }} eyebrow={r.hotel.name} title={days === 7 ? "Weekly report" : "Monthly report"}
        description={`${fmtDay(r.from)} – ${fmtDay(r.to)}. Every number comes from the work recorded in the app.`}
        actions={<>
          <Segmented label="Period" items={RANGES.map((d) => ({ href: `/hotels/${id}/reports?days=${d}`, label: d === 7 ? "Last 7 days" : "Last 30 days", active: d === days }))} />
          <form action={`/hotels/${id}/reports/export?days=${days}`} method="post"><Button type="submit" size="sm" variant="secondary" data-testid="report-csv">Download (CSV)</Button></form>
        </>} />
      {r.housekeeping.unpriced ? <div className="mb-5"><Notice tone="warn">{r.housekeeping.unpriced} clean{r.housekeeping.unpriced === 1 ? " has" : "s have"} no pay rate, so labor cost leaves them out.</Notice></div> : null}
      <div className="grid gap-5 lg:grid-cols-2" data-testid="hotel-report">
        <Card title="Housekeeping" testId="report-housekeeping">
          <DataList items={[
            { label: "Occupied room-nights", value: r.housekeeping.occupied },
            { label: "Rooms cleaned", value: r.housekeeping.cleans },
            { label: "Cleaning hours", value: r.housekeeping.hours },
            { label: "Minutes per occupied room", value: <>{dash(r.housekeeping.minutesPerOccupied)}{r.housekeeping.target !== null ? <span className="text-muted"> (target {r.housekeeping.target})</span> : null}</> },
            { label: "Labor cost", value: money(r.housekeeping.laborCost) },
            { label: "Labor per occupied room", value: money(r.housekeeping.costPerOccupied) },
          ]} />
        </Card>
        <Card title="Quality" testId="report-quality">
          <DataList items={[
            { label: "Inspections", value: r.quality.inspections },
            { label: "Pass rate", value: dash(r.quality.passRate, "%") },
            { label: "Average score", value: dash(r.quality.avgScore) },
            { label: "Re-cleans", value: r.quality.recleans },
          ]} />
        </Card>
        <Card title="Maintenance" testId="report-maintenance">
          <DataList items={[
            { label: "Work orders opened", value: `${r.maintenance.opened} (${r.maintenance.planned} planned)` },
            { label: "Closed", value: r.maintenance.closed },
            { label: "Average time to close", value: r.maintenance.avgHoursToClose === null ? "—" : `${r.maintenance.avgHoursToClose} h` },
            { label: "Cost of closed work", value: <>{money(r.maintenance.cost)} <span className="text-muted">({money(r.maintenance.partsCost)} parts and materials)</span></> },
            { label: "Open now", value: `${r.maintenance.openNow}${r.maintenance.holdingRooms ? ` (${r.maintenance.holdingRooms} holding a room)` : ""}` },
          ]} />
        </Card>
        <Card title="Guest requests" testId="report-requests">
          <DataList items={[
            { label: "Requests", value: r.requests.count },
            { label: "On time", value: dash(r.requests.onTimeRate, "%") },
            { label: "Average time to done", value: dash(r.requests.avgMinutes, " min") },
            { label: "Open now", value: `${r.requests.open}${r.requests.overdue ? ` (${r.requests.overdue} overdue)` : ""}` },
          ]} />
          {r.requests.byType.length ? (
            <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm">{r.requests.byType.map((t) => <li key={t.key} className="flex justify-between"><span>{t.key}</span><span className="text-muted">{t.count}{t.onTimeRate !== null ? ` · ${t.onTimeRate}% on time` : ""}</span></li>)}</ul>
          ) : null}
        </Card>
        <Card title="Supplies">
          <DataList items={[{ label: "Supply cost", value: money(r.supplies.cost) }, { label: "Per occupied room", value: money(r.supplies.perOccupied) }]} />
        </Card>
        <Card title="Attendants" description="Productivity: standard time for their rooms ÷ time taken (100% = on standard)." padded={false}>
          <ul className="divide-y divide-line border-t border-line">{r.housekeeping.people.map((p) => <li key={p.personId} className="flex justify-between px-5 py-2.5 text-sm"><span>{p.name}</span><span className="text-muted">{p.rooms} rooms · {p.productivity === null ? "—" : `${p.productivity}%`}</span></li>)}</ul>
        </Card>
      </div>
    </AppShell>
  );
}
