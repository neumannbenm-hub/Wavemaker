import Link from "next/link";
import { localDate, localTime } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, LinkButton, PageHeader, Segmented, Select, StatusBadge } from "@/components/ui";
import { CategoryBadge } from "@/components/category-badge";
import { DecisionCard } from "@/components/decision-card";
import { loadCategories } from "@/lib/server/categories";
import { requireAccess } from "@/lib/access";
import { decisionsByIds } from "@/lib/server/decision-views";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Icon } from "@/components/shell/icons";
import { Board, STATUS_STYLE, type BoardJob, type BoardRow } from "./board";

const DISPLAY_TZ = "America/New_York";

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export default async function SchedulePage({ searchParams }: {
  searchParams: Promise<{ start?: string; view?: string; by?: string; category?: string; property?: string }>;
}) {
  const access = await requireAccess();
  const sp = await searchParams;
  const view = sp.view === "day" ? "day" : sp.view === "list" ? "list" : "week";
  const by = sp.by === "property" ? "property" : sp.by === "category" ? "category" : "person";
  const today = localDate(new Date(), DISPLAY_TZ);
  const start = /^\d{4}-\d{2}-\d{2}$/.test(sp.start ?? "") ? sp.start! : today;
  const nDays = view === "day" ? 1 : 7;
  const days = Array.from({ length: nDays }, (_, i) => addDays(start, i));
  const supabase = await createSupabaseServerClient();
  const canAssign = access.is_owner || access.memberships.some((m) => ["gm", "hk_lead"].includes(m.role));

  let q = supabase
    .from("jobs")
    .select("id, title, kind, status, window_start, window_end, scheduled_start, assignee_person_id, property_id, category_id, window_too_short, properties(name, timezone)")
    .is("archived_at", null)
    .gte("window_start", new Date(`${addDays(start, -1)}T00:00:00Z`).toISOString())
    .lt("window_start", new Date(`${addDays(start, nDays + 1)}T00:00:00Z`).toISOString())
    .order("window_start");
  if (/^[0-9a-f-]{36}$/.test(sp.category ?? "")) q = q.eq("category_id", sp.category!);
  if (/^[0-9a-f-]{36}$/.test(sp.property ?? "")) q = q.eq("property_id", sp.property!);
  const categories = await loadCategories(supabase);
  const catById = new Map(categories.map((c) => [c.id, c]));
  const [{ data: jobs }, { data: decisions }, { data: properties }, { data: people }, { data: gaps }] = await Promise.all([
    q,
    supabase.from("decisions").select("home_entity_id").eq("home_entity_type", "job").eq("status", "open"),
    supabase.from("properties").select("id, name").eq("status", "active").order("name"),
    supabase.from("people").select("id, full_name, memberships(role)").eq("active", true).is("archived_at", null).order("full_name"),
    canAssign
      ? supabase.from("coverage_days").select("id, day, gap_minutes, decision_id, property_groups(name)").eq("is_gap", true)
        .gte("day", days[0]!).lte("day", days[days.length - 1]!).order("day")
      : Promise.resolve({ data: [] as { id: string; day: string; gap_minutes: number; decision_id: string | null; property_groups: { name: string } | { name: string }[] | null }[] }),
  ]);
  const gapDays = new Set((gaps ?? []).map((g) => g.day));
  const gapDecisions = await decisionsByIds(supabase, access, [...new Set((gaps ?? []).map((g) => g.decision_id).filter(Boolean) as string[])]);
  const openByJob = new Map<string, number>();
  for (const d of decisions ?? []) if (d.home_entity_id) openByJob.set(d.home_entity_id, (openByJob.get(d.home_entity_id) ?? 0) + 1);

  const boardJobs: BoardJob[] = (jobs ?? []).map((j) => {
    const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
    const tz = p?.timezone ?? DISPLAY_TZ;
    const s = new Date(j.scheduled_start ?? j.window_start);
    return {
      id: j.id, title: j.title || j.kind, kind: j.kind, property: p?.name ?? "", propertyId: j.property_id,
      day: localDate(s, tz),
      startLabel: localTime(s, tz),
      timeLabel: `${localTime(new Date(j.window_start), tz)}–${localTime(new Date(j.window_end), tz)}${localDate(new Date(j.window_end), tz) !== localDate(new Date(j.window_start), tz) ? " (+)" : ""}`,
      categoryId: j.category_id, categoryName: catById.get(j.category_id ?? "")?.name ?? "", categoryColor: catById.get(j.category_id ?? "")?.color ?? "slate",
      status: j.status, assigneeId: j.assignee_person_id, tooShort: Boolean(j.window_too_short), openDecisions: openByJob.get(j.id) ?? 0,
    };
  }).filter((j) => days.includes(j.day));

  const fieldPeople = (people ?? []).filter((p) => (p.memberships ?? []).some((m: { role: string }) => ["cleaner", "maintenance", "contractor", "hk_lead"].includes(m.role)));
  const rows: BoardRow[] = by === "person"
    ? [{ id: "unassigned", label: "Unassigned", personId: null }, ...fieldPeople.map((p) => ({ id: p.id, label: p.full_name, personId: p.id }))]
    : by === "category"
      ? categories.filter((c) => boardJobs.some((j) => j.categoryId === c.id)).map((c) => ({ id: c.id, label: c.name, personId: null, color: c.color }))
      : (properties ?? []).filter((p) => boardJobs.some((j) => j.propertyId === p.id)).map((p) => ({ id: p.id, label: p.name, personId: null }));
  const dayLabels = days.map((d) => ({ iso: d, label: new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) }));
  const link = (patch: Record<string, string>) => {
    const params = new URLSearchParams({ start, view, by, ...(sp.category ? { category: sp.category } : {}), ...(sp.property ? { property: sp.property } : {}), ...patch });
    return `/schedule?${params.toString()}`;
  };

  const assigneeName = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  const listView = (testId: string) => (
    <div className="space-y-3" data-testid={testId}>
      {days.map((d, i) => {
        const dayJobs = boardJobs.filter((j) => j.day === d);
        if (!dayJobs.length) {
          return (
            <p key={d} className="flex items-center gap-2 rounded-brand border border-dashed border-line px-4 py-2.5 text-sm text-muted">
              <span className="font-semibold text-fg">{dayLabels[i]!.label}</span>{d === today ? <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">Today</span> : null}<span>· Nothing scheduled</span>
            </p>
          );
        }
        return (
          <Card key={d} title={<span className="flex flex-wrap items-center gap-2">{dayLabels[i]!.label}{d === today ? <span className="rounded-full bg-accent-soft px-2 py-0.5 font-body text-xs font-semibold text-accent">Today</span> : null}<span className="font-body text-sm font-normal text-muted">{dayJobs.length} job{dayJobs.length === 1 ? "" : "s"}</span></span>} padded={false}>
            <ul className="divide-y divide-line border-t border-line text-sm">
              {dayJobs.map((j) => (
                <li key={j.id}>
                  <Link href={`/jobs/${j.id}`} className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-l-4 px-5 py-3 hover:brightness-[0.98] ${(STATUS_STYLE[j.status] ?? "").replace(/bg-\S+/, "bg-card")}`}>
                    <span className="w-32 shrink-0 font-display">{j.timeLabel}</span>
                    <span className="min-w-0">
                      <span className="block font-semibold">{j.property}</span>
                      <span className="block text-muted">{j.title}{j.assigneeId ? ` · ${assigneeName.get(j.assigneeId) ?? ""}` : ""}</span>
                    </span>
                    <span className="flex flex-wrap gap-1.5 sm:ml-auto">
                      {j.categoryName ? <CategoryBadge name={j.categoryName} color={j.categoryColor} /> : null}
                      <StatusBadge status={j.status} />
                      {j.tooShort ? <Badge tone="bad">window too short</Badge> : null}
                      {j.openDecisions ? <Badge tone="bad">decision</Badge> : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
  );

  return (
    <AppShell access={access}>
      <PageHeader title="Schedule" eyebrow={`${dayLabels[0]!.label}${nDays > 1 ? ` – ${dayLabels[nDays - 1]!.label}` : ""}`}
        actions={canAssign ? <LinkButton href="/jobs/new">New job</LinkButton> : null} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav aria-label="Dates" className="inline-flex rounded-brand border border-line bg-card p-0.5 text-sm font-semibold">
          <Link className="rounded-[7px] px-3 py-1.5 text-muted hover:text-fg" href={link({ start: addDays(start, -nDays) })} aria-label="Earlier"><span className="inline-flex items-center gap-1"><Icon name="chevron" className="size-4 rotate-180" />Earlier</span></Link>
          <Link className="rounded-[7px] px-3 py-1.5 hover:bg-subtle" href={link({ start: today })}>Today</Link>
          <Link className="rounded-[7px] px-3 py-1.5 text-muted hover:text-fg" href={link({ start: addDays(start, nDays) })} aria-label="Later"><span className="inline-flex items-center gap-1">Later<Icon name="chevron" className="size-4" /></span></Link>
        </nav>
        <Segmented label="View" items={[
          { href: link({ view: "day" }), label: "Day", active: view === "day" },
          { href: link({ view: "week" }), label: "Week", active: view === "week" },
          { href: link({ view: "list" }), label: "List", active: view === "list" },
        ]} />
        <Segmented label="Group by" items={[
          { href: link({ by: "person" }), label: "By person", active: by === "person" },
          { href: link({ by: "property" }), label: "By property", active: by === "property" },
          { href: link({ by: "category" }), label: "By category", active: by === "category" },
        ]} />
        <form className="flex flex-wrap items-center gap-2 text-sm lg:ml-auto" action="/schedule">
          <input type="hidden" name="start" value={start} /><input type="hidden" name="view" value={view} /><input type="hidden" name="by" value={by} />
          <Select name="category" defaultValue={sp.category ?? ""} aria-label="Category" className="min-h-9 text-sm">
            <option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select name="property" defaultValue={sp.property ?? ""} aria-label="Property" className="min-h-9 text-sm">
            <option value="">All properties</option>{(properties ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <button className="min-h-9 rounded-brand px-3 font-semibold text-accent hover:bg-accent-soft" type="submit">Filter</button>
        </form>
      </div>

      {(gaps ?? []).length > 0 ? (
        <Card tone="danger" title="Short-staffed days" className="mb-4" testId="coverage-gaps"
          description="Forecast work is more than the hours your team is available. Details on the Workforce page.">
          <ul className="mb-3 flex flex-wrap gap-2 text-sm">
            {(gaps ?? []).map((g) => {
              const grp = Array.isArray(g.property_groups) ? g.property_groups[0] : g.property_groups;
              return <li key={g.id}><Badge tone="bad">{new Date(`${g.day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })} · {grp?.name} · short {Math.round((g.gap_minutes / 60) * 10) / 10} h</Badge></li>;
            })}
          </ul>
          <div className="space-y-3">{gapDecisions.map((d) => <DecisionCard key={d.id} d={d} />)}</div>
        </Card>
      ) : null}

      {view === "list" ? listView("schedule-list") : (
        <>
          {/* Phones get the same jobs as a list; the grid needs a wide screen. */}
          <div className="lg:hidden">{listView("schedule-phone-list")}</div>
          <div className="hidden lg:block">
            <Board days={dayLabels.map((d) => ({ ...d, short: gapDays.has(d.iso) }))} rows={rows} jobs={boardJobs} rowKey={by} canAssign={canAssign} today={today} />
          </div>
        </>
      )}
    </AppShell>
  );
}
