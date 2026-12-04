import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { LiveRefresh } from "@/components/live-refresh";
import { Card, EmptyState, LinkButton, PageHeader, StatTile } from "@/components/ui";
import { Icon } from "@/components/shell/icons";
import { ProgressBar, RoomNumber, StatePill } from "@/components/staff-ui";
import { requireManager } from "@/lib/access";
import { loadToday } from "@/lib/server/hotel-ops";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fromNow } from "@/lib/when";

const STATUS: [string, string, string][] = [["dirty", "Dirty", "bg-warn"], ["in_progress", "Being cleaned", "bg-violet"], ["clean", "Clean", "bg-good/60"], ["inspected", "Inspected", "bg-good"], ["out_of_order", "Out of order", "bg-danger"], ["out_of_service", "Out of service", "bg-muted"]];
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(-2).map((w) => w[0]).join("").toUpperCase();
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
        description="Where housekeeping stands right now."
        actions={<><LiveRefresh table="jobs" propertyId={id} /><LinkButton href={`/hotels/${id}/assign`} size="sm">Assign rooms</LinkButton><LinkButton href={`/hotels/${id}/labor`} size="sm" variant="secondary">Labor</LinkButton></>} />

      {/* Where the day stands, at a glance. */}
      <section className="mb-5 grid gap-5 rounded-brand border border-line bg-card p-5 shadow-[var(--shadow)] lg:grid-cols-5" data-testid="today-status">
        <div className="lg:col-span-2">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Rooms done</p>
          <p className="mt-1 font-display text-4xl leading-none" data-testid="today-done">{d.tasksDone} / {d.tasksTotal}</p>
          <ProgressBar done={d.tasksDone} total={d.tasksTotal} className="mt-3" label="Rooms done" />
          <p className="mt-2 flex items-center gap-1 text-sm text-muted"><Icon name="clock" className="size-4" />Shift ends {time(d.shiftEnd)}{p.unassigned ? ` · ${p.unassigned} room${p.unassigned === 1 ? "" : "s"} not assigned` : ""}</p>
        </div>
        <div className="lg:col-span-3">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Rooms by status</p>
          {(() => {
            const total = STATUS.reduce((n, [k]) => n + (p.statusCounts[k] ?? 0), 0);
            return (
              <div className="mt-2 flex h-4 overflow-hidden rounded-full bg-subtle ring-1 ring-inset ring-line" aria-hidden>
                {STATUS.map(([k, , c]) => (p.statusCounts[k] ? <div key={k} className={c} style={{ width: `${((p.statusCounts[k] ?? 0) / Math.max(total, 1)) * 100}%` }} /> : null))}
              </div>
            );
          })()}
          <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-3">
            {STATUS.map(([k, label, c]) => (
              <li key={k} className="flex items-center gap-2" data-testid={`status-${k}`}>
                <span className={`size-2.5 shrink-0 rounded-full ${c}`} aria-hidden /><span className="font-semibold">{p.statusCounts[k] ?? 0}</span> <span className="text-muted">{label}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5" data-testid="today-stats">
        <StatTile label="Arrivals not ready" value={p.arrivalsNotReady.length} tone={p.arrivalsNotReady.some((a) => a.minutesUntil < 60) ? "bad" : p.arrivalsNotReady.length ? "warn" : "good"} testId="today-not-ready" />
        <StatTile label="Behind pace" value={behind} tone={behind ? "warn" : "default"} hint={behind ? "attendants" : "everyone on track"} testId="today-behind" />
        <StatTile label="Waiting for inspection" value={d.inspectionsWaiting} href={`/hotels/${id}/quality`} hint={d.recleansOpen ? `${d.recleansOpen} re-clean${d.recleansOpen === 1 ? "" : "s"} open` : undefined} />
        <StatTile label="Guest requests open" value={d.requestsOpen} href={`/hotels/${id}/requests`} tone={d.requestsOverdue ? "bad" : "default"}
          hint={d.requestsOverdue ? `${d.requestsOverdue} overdue` : undefined} testId="today-requests" />
        <StatTile label="Rooms held by repairs" value={d.roomsHeld.length} href="/maintenance" tone={d.roomsHeld.length ? "warn" : "default"} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Arriving guests whose room isn't ready" padded={false} testId="today-arrivals">
          {p.arrivalsNotReady.length ? (
            <ul className="space-y-2 border-t border-line p-4">
              {p.arrivalsNotReady.map((a) => {
                const soon = a.minutesUntil < 60;
                return (
                  <li key={a.unitId} className={`flex items-center gap-3 rounded-brand border p-2.5 ${soon ? "border-danger/30 bg-danger-soft/50" : "border-line"}`}>
                    <RoomNumber name={a.room} state={soon ? "paused" : "todo"} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{room(a.room)}</span>
                      <span className={`flex items-center gap-1 text-sm ${soon ? "font-semibold text-danger" : "text-muted"}`}>
                        <Icon name="clock" className="size-3.5" />arrives {time(a.arrivalAt)}{a.minutesUntil < 0 ? " (already due)" : soon ? ` (in ${a.minutesUntil} min)` : ""}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : <div className="p-5"><EmptyState title="Every arriving guest's room is ready" /></div>}
        </Card>

        <Card title="Attendants" description="Planned minutes still to do against the time left in the shift." padded={false} testId="today-attendants">
          {p.attendants.length ? (
            <ul className="divide-y divide-line border-t border-line">
              {p.attendants.map((a) => (
                <li key={a.personId} className="flex gap-3 px-5 py-3.5 text-sm" data-testid={`attendant-${a.name}`}>
                  <span className={`grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold ${a.pace === "behind" ? "bg-warn-soft text-warn" : a.pace === "done" ? "bg-good-soft text-good" : "bg-info-soft text-info"}`} aria-hidden>{initials(a.name)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{a.name}</span>
                      <StatePill state={a.pace === "behind" ? "paused" : a.pace === "done" ? "done" : "todo"}>{a.pace === "behind" ? "behind pace" : a.pace === "done" ? "all done" : "on track"}</StatePill>
                    </span>
                    <span className="mt-1.5 flex items-center gap-2">
                      <ProgressBar done={a.done} total={a.assigned} className="h-2" label={`${a.name}: rooms done`} />
                      <span className="shrink-0 text-xs font-semibold text-muted">{a.done}/{a.assigned}</span>
                    </span>
                    <span className="mt-1 block text-muted">{a.done} of {a.assigned} rooms · {a.workedMinutes} min worked · {a.plannedMinutesLeft} min to go</span>
                    {a.inRoom ? <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-violet-soft px-2 py-0.5 text-xs font-semibold text-violet"><span className="size-1.5 animate-pulse rounded-full bg-current" />now in {room(a.inRoom)}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : <div className="p-5"><EmptyState title="Nobody has rooms today">Assign rooms to start the day.</EmptyState></div>}
        </Card>

        <Card title="Rooms held by repairs" padded={false}>
          {d.roomsHeld.length ? (
            <ul className="divide-y divide-line border-t border-line">{d.roomsHeld.map((h) => <li key={h.id}><Link className="flex items-center gap-3 px-5 py-2.5 text-sm hover:bg-subtle/60" href={`/maintenance/${h.id}`}><Icon name="alert" className="size-4 shrink-0 text-warn" /><span className="flex-1 font-semibold">{h.title}</span><Icon name="chevron" className="size-4 text-muted" /></Link></li>)}</ul>
          ) : <p className="px-5 pb-5 text-sm text-muted">None.</p>}
        </Card>

        <Card title="Running low" padded={false} testId="today-low">
          {d.lowStock.length ? (
            <ul className="divide-y divide-line border-t border-line">{d.lowStock.map((s) => <li key={s.id} className="flex items-center gap-3 px-5 py-2.5 text-sm"><span className="size-2 shrink-0 rounded-full bg-warn" aria-hidden /><span className="flex-1">{s.name}</span><span className="font-semibold text-warn">{s.onHand} {s.unit} left</span></li>)}</ul>
          ) : <p className="px-5 pb-5 text-sm text-muted">Nothing is low.</p>}
          <p className="px-5 pb-4 text-sm"><Link className="link" href={`/properties/${id}/supplies`}>Supplies and the draft order →</Link></p>
        </Card>
      </div>
    </AppShell>
  );
}
