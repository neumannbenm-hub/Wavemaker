import Link from "next/link";
import { localDate, localTime } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { Badge, Card } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Board, type BoardJob, type BoardRow } from "./board";

const DISPLAY_TZ = "America/New_York";
const KINDS = ["turnover", "inspection", "maintenance", "winterization", "seasonal", "hk_room", "other"];

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export default async function SchedulePage({ searchParams }: {
  searchParams: Promise<{ start?: string; view?: string; by?: string; kind?: string; property?: string }>;
}) {
  const access = await requireAccess();
  const sp = await searchParams;
  const view = sp.view === "day" ? "day" : sp.view === "list" ? "list" : "week";
  const by = sp.by === "property" ? "property" : "person";
  const today = localDate(new Date(), DISPLAY_TZ);
  const start = /^\d{4}-\d{2}-\d{2}$/.test(sp.start ?? "") ? sp.start! : today;
  const nDays = view === "day" ? 1 : 7;
  const days = Array.from({ length: nDays }, (_, i) => addDays(start, i));
  const supabase = await createSupabaseServerClient();
  const canAssign = access.is_owner || access.memberships.some((m) => ["gm", "hk_lead"].includes(m.role));

  let q = supabase
    .from("jobs")
    .select("id, title, kind, status, window_start, window_end, scheduled_start, assignee_person_id, property_id, window_too_short, properties(name, timezone)")
    .is("archived_at", null)
    .gte("window_start", new Date(`${addDays(start, -1)}T00:00:00Z`).toISOString())
    .lt("window_start", new Date(`${addDays(start, nDays + 1)}T00:00:00Z`).toISOString())
    .order("window_start");
  if (KINDS.includes(sp.kind ?? "")) q = q.eq("kind", sp.kind!);
  if (/^[0-9a-f-]{36}$/.test(sp.property ?? "")) q = q.eq("property_id", sp.property!);
  const [{ data: jobs }, { data: decisions }, { data: properties }, { data: people }] = await Promise.all([
    q,
    supabase.from("decisions").select("home_entity_id").eq("home_entity_type", "job").eq("status", "open"),
    supabase.from("properties").select("id, name").eq("status", "active").order("name"),
    supabase.from("people").select("id, full_name, memberships(role)").eq("active", true).is("archived_at", null).order("full_name"),
  ]);
  const openByJob = new Map<string, number>();
  for (const d of decisions ?? []) if (d.home_entity_id) openByJob.set(d.home_entity_id, (openByJob.get(d.home_entity_id) ?? 0) + 1);

  const boardJobs: BoardJob[] = (jobs ?? []).map((j) => {
    const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
    const tz = p?.timezone ?? DISPLAY_TZ;
    const s = new Date(j.scheduled_start ?? j.window_start);
    return {
      id: j.id, title: j.title || j.kind, kind: j.kind, property: p?.name ?? "", propertyId: j.property_id,
      day: localDate(s, tz),
      timeLabel: `${localTime(new Date(j.window_start), tz)}–${localTime(new Date(j.window_end), tz)}${localDate(new Date(j.window_end), tz) !== localDate(new Date(j.window_start), tz) ? " (+)" : ""}`,
      status: j.status, assigneeId: j.assignee_person_id, tooShort: Boolean(j.window_too_short), openDecisions: openByJob.get(j.id) ?? 0,
    };
  }).filter((j) => days.includes(j.day));

  const fieldPeople = (people ?? []).filter((p) => (p.memberships ?? []).some((m: { role: string }) => ["cleaner", "maintenance", "contractor", "hk_lead"].includes(m.role)));
  const rows: BoardRow[] = by === "person"
    ? [{ id: "unassigned", label: "Unassigned", personId: null }, ...fieldPeople.map((p) => ({ id: p.id, label: p.full_name, personId: p.id }))]
    : (properties ?? []).filter((p) => boardJobs.some((j) => j.propertyId === p.id)).map((p) => ({ id: p.id, label: p.name, personId: null }));
  const dayLabels = days.map((d) => ({ iso: d, label: new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) }));
  const link = (patch: Record<string, string>) => {
    const params = new URLSearchParams({ start, view, by, ...(sp.kind ? { kind: sp.kind } : {}), ...(sp.property ? { property: sp.property } : {}), ...patch });
    return `/schedule?${params.toString()}`;
  };

  return (
    <AppShell access={access}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Schedule</h1>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link className="underline" href={link({ start: addDays(start, -nDays) })}>← Earlier</Link>
          <Link className="underline" href={link({ start: today })}>Today</Link>
          <Link className="underline" href={link({ start: addDays(start, nDays) })}>Later →</Link>
          <span className="text-[var(--muted)]">|</span>
          <Link className={view === "day" ? "font-semibold" : "underline"} href={link({ view: "day" })}>Day</Link>
          <Link className={view === "week" ? "font-semibold" : "underline"} href={link({ view: "week" })}>Week</Link>
          <Link className={view === "list" ? "font-semibold" : "underline"} href={link({ view: "list" })}>List</Link>
          <span className="text-[var(--muted)]">|</span>
          <Link className={by === "person" ? "font-semibold" : "underline"} href={link({ by: "person" })}>By person</Link>
          <Link className={by === "property" ? "font-semibold" : "underline"} href={link({ by: "property" })}>By property</Link>
          {canAssign ? <Link href="/jobs/new" className="rounded-lg bg-[var(--accent)] px-3 py-1.5 font-medium text-white">New job</Link> : null}
        </div>
      </div>
      <form className="mb-3 flex flex-wrap gap-2 text-sm" action="/schedule">
        <input type="hidden" name="start" value={start} /><input type="hidden" name="view" value={view} /><input type="hidden" name="by" value={by} />
        <select name="kind" defaultValue={sp.kind ?? ""} className="rounded border border-[var(--border)] bg-transparent px-2 py-1" aria-label="Job type">
          <option value="">All job types</option>{KINDS.map((k) => <option key={k} value={k}>{k.replace("_", " ")}</option>)}
        </select>
        <select name="property" defaultValue={sp.property ?? ""} className="rounded border border-[var(--border)] bg-transparent px-2 py-1" aria-label="Property">
          <option value="">All properties</option>{(properties ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button className="underline" type="submit">Filter</button>
      </form>

      {view === "list" ? (
        <div className="space-y-3" data-testid="schedule-list">
          {days.map((d, i) => (
            <Card key={d} title={dayLabels[i]!.label}>
              <ul className="space-y-2 text-sm">
                {boardJobs.filter((j) => j.day === d).map((j) => (
                  <li key={j.id}>
                    <Link href={`/jobs/${j.id}`} className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{j.property}</span><span className="text-[var(--muted)]">{j.title} · {j.timeLabel}</span>
                      <Badge tone={j.status === "unassigned" ? "warn" : j.status === "completed" ? "good" : "neutral"}>{j.status.replace("_", " ")}</Badge>
                      {j.tooShort ? <Badge tone="bad">window too short</Badge> : null}
                      {j.openDecisions ? <Badge tone="bad">decision</Badge> : null}
                    </Link>
                  </li>
                ))}
                {boardJobs.every((j) => j.day !== d) ? <li className="text-[var(--muted)]">Nothing scheduled.</li> : null}
              </ul>
            </Card>
          ))}
        </div>
      ) : (
        <Board days={dayLabels} rows={rows} jobs={boardJobs} rowKey={by} canAssign={canAssign} />
      )}
    </AppShell>
  );
}
