import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Card, EmptyState, Field, Input, Notice, PageHeader, Segmented, StatTile } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { loadLabor } from "@/lib/server/hotel-ops";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dateFromNow } from "@/lib/when";
import { saveLaborTarget } from "../../actions";

const RANGES = [7, 30] as const;
const money = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD" }));
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

export default async function HotelLaborPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ days?: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const wanted = (await searchParams).days;
  const days = RANGES.find((d) => String(d) === wanted) ?? 7;
  const supabase = await createSupabaseServerClient();
  const l = await loadLabor(supabase, id, dateFromNow(-(days - 1)), days);
  if (!l) notFound();
  const over = (m: number | null) => l.target !== null && m !== null && m > l.target;

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}`, label: "Room board" }} eyebrow={l.hotel.name} title="Housekeeping labor"
        description="Cleaning time and cost per occupied room, from time on task (pauses left out), pay rates and the supplies each clean used."
        actions={<Segmented label="Period" items={RANGES.map((d) => ({ href: `/hotels/${id}/labor?days=${d}`, label: `${d} days`, active: d === days }))} />} />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="labor-summary">
        <StatTile label="Occupied room-nights" value={l.total.occupied} />
        <StatTile label="Minutes per occupied room" value={l.total.minutesPerOccupied ?? "—"} tone={over(l.total.minutesPerOccupied) ? "warn" : "default"}
          hint={l.target !== null ? `Target ${l.target}` : "No target set"} testId="labor-mpor" />
        <StatTile label="Labor cost per occupied room" value={money(l.total.costPerOccupied)} testId="labor-cpor" />
        <StatTile label="Supplies per occupied room" value={money(l.total.supplyPerOccupied)} testId="labor-supplies" />
      </div>
      {l.unpriced ? <div className="mb-5"><Notice tone="warn">{l.unpriced} clean{l.unpriced === 1 ? " has" : "s have"} no pay rate, so the cost leaves them out. Add rates under Workforce → Pay rates.</Notice></div> : null}

      <div className="grid gap-5 lg:grid-cols-5">
        <Card title="By day" padded={false} className="lg:col-span-3" testId="labor-days">
          <table className="w-full border-t border-line text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-muted"><th className="px-5 py-2">Day</th><th className="py-2">Occupied</th><th className="py-2">Cleans</th><th className="py-2">Min / occ. room</th><th className="py-2">Labor</th><th className="py-2 pr-5">Supplies</th></tr></thead>
            <tbody className="divide-y divide-line">
              {l.days.map((d) => (
                <tr key={d.day}>
                  <td className="px-5 py-2">{fmtDay(d.day)}</td><td className="py-2">{d.occupied}</td><td className="py-2">{d.cleans}</td>
                  <td className={`py-2 ${over(d.minutesPerOccupied) ? "font-semibold text-warn" : ""}`}>{d.minutesPerOccupied ?? "—"}</td>
                  <td className="py-2">{money(d.cost)}</td><td className="py-2 pr-5">{money(d.supplyCost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <div className="space-y-5 lg:col-span-2">
          <Card title="By attendant" description="Productivity = the standard time for the rooms they did ÷ the time they took. 100% is on standard; re-cleans count as extra time." padded={false} testId="labor-people">
            {l.byPerson.length ? (
              <table className="w-full border-t border-line text-sm">
                <thead><tr className="text-left text-xs uppercase tracking-wide text-muted"><th className="px-5 py-2">Name</th><th className="py-2">Rooms</th><th className="py-2">Hours</th><th className="py-2 pr-5">Productivity</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {l.byPerson.map((p) => (
                    <tr key={p.personId} data-testid={`labor-person-${p.name}`}>
                      <td className="px-5 py-2 font-semibold">{p.name}</td><td className="py-2">{p.rooms}</td><td className="py-2">{Math.round(p.minutes / 6) / 10}</td>
                      <td className={`py-2 pr-5 ${p.productivity !== null && p.productivity < 85 ? "text-warn" : ""}`}>{p.productivity === null ? "—" : `${p.productivity}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <div className="p-5"><EmptyState title="No finished cleans in this period" /></div>}
          </Card>
          <Card title="Target" tone="cream">
            <ActionForm action={saveLaborTarget} testId="labor-target">
              <input type="hidden" name="property_id" value={id} />
              <Field label="Target cleaning minutes per occupied room" hint="Leave empty for no target. Days over it are highlighted.">
                <Input name="target" type="number" min={1} max={600} step={0.5} defaultValue={l.target ?? ""} />
              </Field>
            </ActionForm>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
