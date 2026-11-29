import Link from "next/link";
import { localDate, localTime } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { CategoryBadge } from "@/components/category-badge";
import { EmptyState, Notice, PageHeader, StatusBadge } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

function windowBounds() {
  const now = Date.now();
  return { from: new Date(now - 12 * 3600_000).toISOString(), to: new Date(now + 48 * 3600_000).toISOString() };
}

/** Field home: my jobs today and tomorrow, in order, with directions. */
export default async function MyDayPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const access = await requireAccess();
  const { done } = await searchParams;
  const supabase = await createSupabaseServerClient();
  const bounds = windowBounds();
  const { data: jobs } = await supabase
    .from("jobs")
    .select("id, title, kind, status, window_start, window_end, scheduled_start, properties(id, name, address, timezone), work_categories(name, color)")
    .eq("assignee_person_id", access.person_id)
    .is("archived_at", null)
    .not("status", "in", "(cancelled)")
    .gte("window_end", bounds.from)
    .lt("window_start", bounds.to)
    .order("window_start");

  const byDay = new Map<string, NonNullable<typeof jobs>>();
  for (const j of jobs ?? []) {
    const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
    const day = localDate(new Date(j.scheduled_start ?? j.window_start), p?.timezone ?? "America/New_York");
    byDay.set(day, [...(byDay.get(day) ?? []), j]);
  }

  return (
    <AppShell access={access}>
      <PageHeader title="My day" description="Your jobs today and tomorrow, in order." />
      {done ? <div className="mb-4"><Notice>Job finished. Nice work!</Notice></div> : null}
      <div className="space-y-5" data-testid="my-day">
        {[...byDay.entries()].map(([day, list]) => (
          <section key={day}>
            <h2 className="mb-2 text-xl">{new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" })}</h2>
            <ol className="space-y-3">
              {list.map((j) => {
                const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
                const tz = p?.timezone ?? "America/New_York";
                return (
                  <li key={j.id} className="rounded-brand border border-line bg-card p-4 shadow-[var(--shadow)]">
                    <Link href={`/field/jobs/${j.id}`} className="block">
                      <p className="font-display text-xl">{p?.name}</p>
                      <p className="text-sm text-muted">{j.title || j.kind} · {localTime(new Date(j.window_start), tz)}–{localTime(new Date(j.window_end), tz)}</p>
                    </Link>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                      {(() => { const c = Array.isArray(j.work_categories) ? j.work_categories[0] : j.work_categories; return c ? <CategoryBadge name={c.name} color={c.color} /> : null; })()}
                      <StatusBadge status={j.status} />
                      {p?.address ? (
                        <a className="inline-flex min-h-9 items-center rounded-brand border border-line bg-card px-3 font-semibold text-accent" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.address)}`}>Directions</a>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
        {byDay.size === 0 ? <EmptyState title="No jobs today or tomorrow">Enjoy the break. New jobs show up here as soon as they are assigned.</EmptyState> : null}
      </div>
    </AppShell>
  );
}
