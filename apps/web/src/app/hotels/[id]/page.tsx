import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { DecisionCard } from "@/components/decision-card";
import { LiveRefresh } from "@/components/live-refresh";
import { Badge, Card, EmptyState, LinkButton, PageHeader, Select } from "@/components/ui";
import { isManager, requireAccess } from "@/lib/access";
import { decisionsFor } from "@/lib/server/decision-views";
import { HK_STATUSES, loadBoard, OCC_LABEL, STATUS_LABEL, type BoardRoom } from "@/lib/server/hotel-board";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { STATUS_TEXT, STATUS_TILE } from "@/lib/hotel-ui";

export default async function RoomBoardPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ zone?: string; status?: string; occ?: string }> }) {
  const access = await requireAccess();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const board = await loadBoard(supabase, id);
  if (!board || board.hotel.business_unit !== "hotel") notFound();
  const manager = isManager(access);
  const decisions = manager ? (await decisionsFor(supabase, access, "hotel_board", id)).filter((d) => d.status === "open") : [];

  let rooms = board.rooms;
  if (sp.zone) rooms = rooms.filter((r) => r.zoneId === sp.zone);
  if (sp.status) rooms = rooms.filter((r) => r.status === sp.status);
  if (sp.occ) rooms = rooms.filter((r) => r.occupancy === sp.occ);
  const counts = Object.fromEntries(HK_STATUSES.map((s) => [s, board.rooms.filter((r) => r.status === s).length]));
  const priority = board.rooms.filter((r) => r.priority).sort((a, b) => (a.arrival ?? "99").localeCompare(b.arrival ?? "99"));
  const groups = new Map<string, BoardRoom[]>();
  for (const r of rooms) groups.set(r.zoneName, [...(groups.get(r.zoneName) ?? []), r]);
  const dayLabel = new Date(`${board.today}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/hotels", label: "Hotels" }} eyebrow={dayLabel} title={`${board.hotel.name} · Room board`}
        actions={<><LiveRefresh table="units" propertyId={id} /><LinkButton href={`/hotels/${id}/requests`} size="sm" variant="secondary">Guest requests</LinkButton>{manager ? <><LinkButton href={`/hotels/${id}/today`} size="sm">Today</LinkButton><LinkButton href={`/hotels/${id}/assign`} size="sm" variant="secondary">Assign rooms</LinkButton><LinkButton href={`/hotels/${id}/settings`} variant="secondary" size="sm">Settings & rules</LinkButton><LinkButton href={`/hotels/${id}/quality`} variant="secondary" size="sm">Quality</LinkButton><LinkButton href={`/hotels/${id}/lost-found`} variant="secondary" size="sm">Lost & found</LinkButton><LinkButton href={`/hotels/${id}/reports`} variant="secondary" size="sm">Reports</LinkButton><LinkButton href={`/hotels/${id}/rollout`} variant="secondary" size="sm">Go-live</LinkButton><LinkButton href={`/hotels/${id}/setup`} variant="secondary" size="sm">Rooms & floors</LinkButton></> : null}</>} />

      {decisions.length ? <div className="mb-5 space-y-3">{decisions.map((d) => <DecisionCard key={d.id} d={d} />)}</div> : null}

      <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-6" data-testid="status-counts">
        {HK_STATUSES.map((s) => (
          <Link key={s} href={sp.status === s ? `/hotels/${id}` : `?status=${s}`} className={`rounded-brand border px-3 py-2 ${STATUS_TILE[s]} ${sp.status === s ? "ring-2 ring-accent" : ""}`}>
            <span className={`block font-display text-2xl leading-none ${STATUS_TEXT[s]}`}>{counts[s]}</span>
            <span className="text-xs font-semibold">{STATUS_LABEL[s]}</span>
          </Link>
        ))}
      </div>

      {priority.length ? (
        <Card tone="warn" title="Arrivals today, not ready yet" className="mb-4" testId="priority-rooms">
          <ul className="flex flex-wrap gap-2 text-sm">
            {priority.map((r) => <li key={r.id}><Link href={`/hotels/${id}/rooms/${r.id}`}><Badge tone="warn">Room {r.name} · {r.arrival ?? "today"} · {STATUS_LABEL[r.status]}</Badge></Link></li>)}
          </ul>
        </Card>
      ) : null}

      <form className="mb-4 flex flex-wrap items-center gap-2 text-sm" action={`/hotels/${id}`}>
        <Select name="zone" defaultValue={sp.zone ?? ""} aria-label="Floor or zone" className="min-h-9 text-sm">
          <option value="">All floors</option>{board.zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
        </Select>
        <Select name="status" defaultValue={sp.status ?? ""} aria-label="Status" className="min-h-9 text-sm">
          <option value="">Any status</option>{HK_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </Select>
        <Select name="occ" defaultValue={sp.occ ?? ""} aria-label="Occupancy" className="min-h-9 text-sm">
          <option value="">Any occupancy</option>{Object.entries(OCC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <button className="min-h-9 rounded-brand px-3 font-semibold text-accent hover:bg-accent-soft" type="submit">Filter</button>
      </form>

      {board.rooms.length === 0 ? <EmptyState title="No rooms set up yet">Add floors and rooms under Rooms & floors.</EmptyState> : null}
      <div className="space-y-6" data-testid="room-board">
        {[...groups.entries()].map(([zone, list]) => (
          <section key={zone}>
            <h2 className="mb-2 text-lg">{zone}</h2>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
              {list.map((r) => (
                <li key={r.id}>
                  <Link href={`/hotels/${id}/rooms/${r.id}`} data-testid={`room-${r.name}`} data-status={r.status}
                    className={`block h-full rounded-brand border p-3 transition hover:shadow-md ${STATUS_TILE[r.status]} ${r.priority ? "ring-2 ring-warn" : ""}`}>
                    <span className="flex items-start justify-between gap-2">
                      <span className="font-display text-2xl leading-none">{r.name}</span>
                      <span className="flex gap-1">{r.dnd ? <Badge tone="bad">DND</Badge> : null}{r.workOrders ? <Badge tone="warn">WO {r.workOrders}</Badge> : null}</span>
                    </span>
                    <span className={`mt-1 block text-sm font-semibold ${STATUS_TEXT[r.status]}`} data-testid="room-status">{STATUS_LABEL[r.status]}</span>
                    <span className="block text-xs text-muted">{r.roomType ?? ""}</span>
                    <span className="mt-2 flex flex-wrap gap-1">
                      <Badge tone={r.occupancy === "vacant" ? "neutral" : r.occupancy === "stayover" ? "info" : "violet"}>{OCC_LABEL[r.occupancy]}</Badge>
                      {r.departure ? <Badge>out {r.departure}</Badge> : null}
                      {r.arrival ? <Badge tone="warn">in {r.arrival}</Badge> : null}
                    </span>
                    {r.attendant ? <span className="mt-1 block truncate text-xs">{r.attendant}</span> : null}
                    {r.pmsStatus && r.pmsStatus.toLowerCase() !== STATUS_LABEL[r.status]?.toLowerCase() ? <span className="mt-1 block text-[11px] text-muted">Booking system: {r.pmsStatus}</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </AppShell>
  );
}
