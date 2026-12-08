import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, EmptyState, LinkButton, PageHeader, Segmented, StatTile } from "@/components/ui";
import { isManager, requireMaintenance } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fmtDate, one, WO_STATUS } from "@/lib/maintenance-ui";
import { PRIORITY_TONE, TICKET_STATUS_TONE } from "@/lib/ticket-ui";
import { Icon } from "@/components/shell/icons";
import { DayClockCard } from "@/components/time-clock";
import { MaintenanceTabs } from "./tabs";

const STRIPE: Record<string, string> = { urgent: "border-l-danger", high: "border-l-warn", normal: "border-l-info", low: "border-l-line" };
const TILE: Record<string, string> = { urgent: "bg-danger-soft text-danger", high: "bg-warn-soft text-warn", normal: "bg-info-soft text-info", low: "bg-subtle text-muted" };

const OPEN = ["open", "in_progress", "waiting"];
type Named = { name: string } | { name: string }[] | null;

export default async function MaintenancePage({ searchParams }: { searchParams: Promise<{ show?: string; property?: string; mine?: string }> }) {
  const access = await requireMaintenance();
  const q = await searchParams;
  const show = q.show === "done" ? "done" : q.show === "all" ? "all" : "open";
  const property = q.property && /^[0-9a-f-]{36}$/.test(q.property) ? q.property : null;
  const mine = q.mine === "1";
  const supabase = await createSupabaseServerClient();
  let query = supabase.from("items")
    .select("id, title, status, priority, due_at, created_at, blocks_room, vendor_requested_at, pm_plan_id, owner_person_id, property_id, properties(name), units(name), assets(name), vendors(name), people:owner_person_id(full_name)")
    .eq("type", "work_order").is("archived_at", null).order("created_at", { ascending: false }).limit(300);
  if (show === "open") query = query.in("status", OPEN);
  if (show === "done") query = query.in("status", ["done", "cancelled"]);
  if (property) query = query.eq("property_id", property);
  if (mine) query = query.eq("owner_person_id", access.person_id);
  const [{ data: rows }, { data: props }] = await Promise.all([query, supabase.from("properties").select("id, name").is("archived_at", null).order("name")]);
  const list = rows ?? [];
  const now = new Date().toISOString();
  const open = list.filter((r) => OPEN.includes(r.status));
  const rank: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
  const sorted = show === "open" ? [...list].sort((a, b) => rank[a.priority]! - rank[b.priority]! || (a.due_at ?? "9").localeCompare(b.due_at ?? "9")) : list;
  const href = (o: Record<string, string | null>) => {
    const s = new URLSearchParams();
    const v = { show, property, mine: mine ? "1" : null, ...o };
    for (const [k, x] of Object.entries(v)) if (x && !(k === "show" && x === "open")) s.set(k, x);
    return `/maintenance${s.size ? `?${s}` : ""}`;
  };

  return (
    <AppShell access={access}>
      <PageHeader title="Maintenance" description="Repairs and planned upkeep at every property. Work orders that take a hotel room out keep it out of order until they're done."
        actions={<><MaintenanceTabs active="orders" /><LinkButton href="/maintenance/new">New work order</LinkButton></>} />
      <DayClockCard personId={access.person_id} />
      {show === "open" ? (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="wo-stats">
          <StatTile label="Open" value={open.length} href={href({ show: "open" })} />
          <StatTile label="Urgent or high" value={open.filter((r) => ["urgent", "high"].includes(r.priority)).length} tone={open.some((r) => r.priority === "urgent") ? "bad" : "default"} />
          <StatTile label="Holding a room" value={open.filter((r) => r.blocks_room).length} tone={open.some((r) => r.blocks_room) ? "warn" : "default"} />
          <StatTile label="Waiting on a vendor" value={open.filter((r) => r.status === "waiting" && r.vendor_requested_at).length} />
        </div>
      ) : null}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented label="Show" items={[{ href: href({ show: "open" }), label: "Open", active: show === "open" }, { href: href({ show: "done" }), label: "Closed", active: show === "done" }, { href: href({ show: "all" }), label: "All", active: show === "all" }]} />
        <Segmented label="Whose" items={[{ href: href({ mine: null }), label: "Everyone's", active: !mine }, { href: href({ mine: "1" }), label: "Mine", active: mine }]} />
        {(props ?? []).length > 1 ? (
          <form className="flex items-center gap-2 text-sm" action="/maintenance">
            {show !== "open" ? <input type="hidden" name="show" value={show} /> : null}{mine ? <input type="hidden" name="mine" value="1" /> : null}
            <label className="sr-only" htmlFor="wo-property">Property</label>
            <select id="wo-property" name="property" defaultValue={property ?? ""} className="min-h-9 rounded-brand border border-line bg-card px-2">
              <option value="">All properties</option>{(props ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="submit" className="font-semibold text-accent underline">Filter</button>
          </form>
        ) : null}
      </div>
      <Card padded={false} testId="work-orders">
        {sorted.length ? (
          <ul className="divide-y divide-line">
            {sorted.map((r) => {
              const room = one(r.units as Named)?.name;
              const asset = one(r.assets as Named)?.name;
              const who = one(r.people as { full_name: string } | { full_name: string }[] | null)?.full_name ?? one(r.vendors as Named)?.name;
              return (
                <li key={r.id}>
                  <Link href={`/maintenance/${r.id}`} className={`flex items-center gap-4 border-l-4 px-4 py-3.5 hover:bg-subtle/60 ${STRIPE[r.priority] ?? "border-l-line"} ${OPEN.includes(r.status) ? "" : "opacity-70"}`} data-testid="work-order-row">
                    <span className={`hidden size-10 shrink-0 place-items-center rounded-brand sm:grid ${TILE[r.priority] ?? TILE.low}`} aria-hidden>
                      <Icon name={r.pm_plan_id ? "schedule" : r.priority === "urgent" ? "alert" : "maintenance"} className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{r.title}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted">
                        <span className="inline-flex items-center gap-1"><Icon name="properties" className="size-3.5" />{one(r.properties as Named)?.name}{room ? ` · ${/^\d/.test(room) ? `Room ${room}` : room}` : ""}{asset ? ` · ${asset}` : ""}</span>
                        <span className={`inline-flex items-center gap-1 ${who ? "" : "font-semibold text-warn"}`}><Icon name="me" className="size-3.5" />{who ?? "unassigned"}</span>
                        {r.due_at ? <span className={`inline-flex items-center gap-1 ${OPEN.includes(r.status) && r.due_at < now ? "font-semibold text-danger" : ""}`}><Icon name="clock" className="size-3.5" />due {fmtDate(r.due_at)}</span> : null}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:items-center">
                      {r.pm_plan_id ? <Badge tone="info">planned</Badge> : null}
                      {r.blocks_room && OPEN.includes(r.status) ? <Badge tone="warn">room out</Badge> : null}
                      <Badge tone={PRIORITY_TONE[r.priority]}>{r.priority}</Badge>
                      <Badge tone={TICKET_STATUS_TONE[r.status]}>{WO_STATUS[r.status] ?? r.status}</Badge>
                    </span>
                    <Icon name="chevron" className="hidden size-4 shrink-0 text-muted sm:block" />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <div className="p-5"><EmptyState title={show === "open" ? "No open work orders" : "Nothing here"}>{isManager(access) ? "Planned work appears here from Schedules; repairs come from the room board, staff reports, inspections or New work order." : "Work at your properties appears here."}</EmptyState></div>}
      </Card>
    </AppShell>
  );
}
