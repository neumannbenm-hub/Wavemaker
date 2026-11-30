import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { LiveRefresh } from "@/components/live-refresh";
import { Badge, Card, EmptyState, LinkButton, PageHeader, StatTile } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { loadToday } from "@/lib/server/hotel-ops";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fromNow } from "@/lib/when";

const STATUS: [string, string][] = [["dirty", "Dirty"], ["in_progress", "Being cleaned"], ["clean", "Clean"], ["inspected", "Inspected"], ["out_of_order", "Out of order"], ["out_of_service", "Out of service"]];
const room = (n: string) => (/^\d/.test(n) ? `Room ${n}` : n);

export default async function HotelTodayPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const now = fromNow(0);
  const d = await loadToday(supabase, id, now);
  if (!d) notFound();
  const time = (t: Date) => t.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: d.tz });
  const p = d.pulse;
  const behind = p.attendants.filter((a) => a.pace === "behind").length;

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}`, label: "Room board" }} eyebrow={d.hotel.name} title="Today"
        description={`Where housekeeping stands right now. Shift ends ${time(d.shiftEnd)}.`}
        actions={<><LiveRefresh table="jobs" propertyId={id} /><LinkButton href={`/hotels/${id}/assign`} size="sm">Assign rooms</LinkButton><LinkButton href={`/hotels/${id}/labor`} size="sm" variant="secondary">Labor</LinkButton></>} />

      <div className="mb-5 grid gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="today-stats">
        <StatTile label="Rooms done" value={`${d.tasksDone} / ${d.tasksTotal}`} testId="today-done" />
        <StatTile label="Arrivals not ready" value={p.arrivalsNotReady.length} tone={p.arrivalsNotReady.some((a) => a.minutesUntil < 60) ? "bad" : p.arrivalsNotReady.length ? "warn" : "default"} testId="today-not-ready" />
        <StatTile label="Behind pace" value={behind} tone={behind ? "warn" : "default"} hint={p.unassigned ? `${p.unassigned} room${p.unassigned === 1 ? "" : "s"} not assigned` : undefined} testId="today-behind" />
        <StatTile label="Waiting for inspection" value={d.inspectionsWaiting} href={`/hotels/${id}/quality`} hint={d.recleansOpen ? `${d.recleansOpen} re-clean${d.recleansOpen === 1 ? "" : "s"} open` : undefined} />
        <StatTile label="Guest requests open" value={d.requestsOpen} href={`/hotels/${id}/requests`} tone={d.requestsOverdue ? "bad" : "default"}
          hint={d.requestsOverdue ? `${d.requestsOverdue} overdue` : undefined} testId="today-requests" />
        <StatTile label="Rooms held by repairs" value={d.roomsHeld.length} href="/maintenance" tone={d.roomsHeld.length ? "warn" : "default"} />
      </div>

      <Card className="mb-5" title="Rooms by status" testId="today-status">
        <div className="flex flex-wrap gap-2">
          {STATUS.map(([k, label]) => <span key={k} className="rounded-brand border border-line px-3 py-1.5 text-sm" data-testid={`status-${k}`}><span className="font-semibold">{p.statusCounts[k] ?? 0}</span> {label}</span>)}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Arriving guests whose room isn't ready" padded={false} testId="today-arrivals">
          {p.arrivalsNotReady.length ? (
            <ul className="divide-y divide-line border-t border-line">
              {p.arrivalsNotReady.map((a) => (
                <li key={a.unitId} className="flex items-center justify-between gap-2 px-5 py-2.5 text-sm">
                  <span className="font-semibold">{room(a.room)}</span>
                  <span className={a.minutesUntil < 60 ? "font-semibold text-danger" : "text-muted"}>arrives {time(a.arrivalAt)}{a.minutesUntil < 0 ? " (already due)" : a.minutesUntil < 60 ? ` (in ${a.minutesUntil} min)` : ""}</span>
                </li>
              ))}
            </ul>
          ) : <div className="p-5"><EmptyState title="Every arriving guest's room is ready" /></div>}
        </Card>

        <Card title="Attendants" description="Planned minutes still to do against the time left in the shift." padded={false} testId="today-attendants">
          {p.attendants.length ? (
            <ul className="divide-y divide-line border-t border-line">
              {p.attendants.map((a) => (
                <li key={a.personId} className="px-5 py-3 text-sm" data-testid={`attendant-${a.name}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{a.name}</span>
                    <Badge tone={a.pace === "behind" ? "warn" : a.pace === "done" ? "good" : "info"}>{a.pace === "behind" ? "behind pace" : a.pace === "done" ? "all done" : "on track"}</Badge>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-subtle" aria-hidden><div className="h-full bg-good" style={{ width: `${a.assigned ? Math.round((a.done / a.assigned) * 100) : 0}%` }} /></div>
                  <p className="mt-1 text-muted">{a.done} of {a.assigned} rooms · {a.workedMinutes} min worked · {a.plannedMinutesLeft} min to go{a.inRoom ? ` · now in ${room(a.inRoom)}` : ""}</p>
                </li>
              ))}
            </ul>
          ) : <div className="p-5"><EmptyState title="Nobody has rooms today">Assign rooms to start the day.</EmptyState></div>}
        </Card>

        <Card title="Rooms held by repairs" padded={false}>
          {d.roomsHeld.length ? (
            <ul className="divide-y divide-line border-t border-line">{d.roomsHeld.map((h) => <li key={h.id} className="px-5 py-2.5 text-sm"><Link className="link" href={`/maintenance/${h.id}`}>{h.title}</Link></li>)}</ul>
          ) : <p className="px-5 pb-5 text-sm text-muted">None.</p>}
        </Card>

        <Card title="Running low" padded={false} testId="today-low">
          {d.lowStock.length ? (
            <ul className="divide-y divide-line border-t border-line">{d.lowStock.map((s) => <li key={s.id} className="flex justify-between px-5 py-2.5 text-sm"><span>{s.name}</span><span className="text-warn">{s.onHand} {s.unit} left</span></li>)}</ul>
          ) : <p className="px-5 pb-5 text-sm text-muted">Nothing is low.</p>}
          <p className="px-5 pb-4 text-sm"><Link className="link" href={`/properties/${id}/supplies`}>Supplies and the draft order →</Link></p>
        </Card>
      </div>
    </AppShell>
  );
}
