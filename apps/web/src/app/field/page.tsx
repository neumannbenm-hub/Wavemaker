import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { localDate, localTime } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { CategoryBadge } from "@/components/category-badge";
import { Icon } from "@/components/shell/icons";
import { DayClockCard } from "@/components/time-clock";
import { EmptyState, Notice, PageHeader, StatusBadge } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const TZ = "America/New_York";

function windowBounds() {
  const now = Date.now();
  return { from: new Date(now - 12 * 3600_000).toISOString(), to: new Date(now + 48 * 3600_000).toISOString() };
}

/** Field home: my jobs today and tomorrow, in order, with directions. */
export default async function MyDayPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const access = await requireAccess();
  const { done } = await searchParams;
  const t = await getTranslations("staff");
  const locale = await getLocale();
  const supabase = await createSupabaseServerClient();
  const bounds = windowBounds();
  const { data: jobs } = await supabase
    .from("jobs")
    .select("id, title, kind, status, window_start, window_end, scheduled_start, estimated_minutes, properties(id, name, address, timezone), work_categories(name, color)")
    .eq("assignee_person_id", access.person_id)
    .is("archived_at", null)
    .not("status", "in", "(cancelled)")
    .gte("window_end", bounds.from)
    .lt("window_start", bounds.to)
    .order("window_start");

  const byDay = new Map<string, NonNullable<typeof jobs>>();
  for (const j of jobs ?? []) {
    const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
    const day = localDate(new Date(j.scheduled_start ?? j.window_start), p?.timezone ?? TZ);
    byDay.set(day, [...(byDay.get(day) ?? []), j]);
  }
  const today = localDate(new Date(), TZ);
  const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const next = (jobs ?? []).find((j) => !["completed", "cancelled"].includes(j.status));
  const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <AppShell access={access}>
      <PageHeader title={t("myDayTitle")} description={t("myDayHint")} />
      {done ? <div className="mb-4"><Notice>{t("jobFinished")}</Notice></div> : null}
      <DayClockCard personId={access.person_id} />
      <div className="space-y-6" data-testid="my-day">
        {[...byDay.entries()].map(([day, list]) => (
          <section key={day}>
            <h2 className="mb-2 flex items-baseline gap-2 text-xl">
              {day === today ? t("today") : day === tomorrow ? t("tomorrow") : null}
              <span className="font-body text-sm font-normal text-muted">{dayLabel(day)}</span>
            </h2>
            <ol className="space-y-3">
              {list.map((j) => {
                const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
                const tz = p?.timezone ?? TZ;
                const c = Array.isArray(j.work_categories) ? j.work_categories[0] : j.work_categories;
                const isNext = next?.id === j.id;
                const finished = j.status === "completed";
                return (
                  <li key={j.id} className={`overflow-hidden rounded-brand border bg-card shadow-[var(--shadow)] ${isNext ? "border-accent ring-2 ring-accent/25" : "border-line"} ${finished ? "opacity-70" : ""}`}>
                    <Link href={`/field/jobs/${j.id}`} className="flex gap-4 p-4">
                      <span className="w-16 shrink-0 text-center">
                        <span className="block font-display text-2xl leading-none">{localTime(new Date(j.window_start), tz)}</span>
                        <span className="mt-1 block text-xs text-muted">{localTime(new Date(j.window_end), tz)}</span>
                      </span>
                      <span className="min-w-0 flex-1 border-l border-line pl-4">
                        {isNext ? <span className="mb-0.5 block text-xs font-semibold uppercase tracking-[0.14em] text-accent">{t("nextUp")}</span> : null}
                        <span className="block font-display text-xl leading-tight">{p?.name}</span>
                        <span className="mt-0.5 block text-sm text-muted">{j.title || j.kind}{j.estimated_minutes ? ` · ${t("minutesShort", { minutes: j.estimated_minutes })}` : ""}</span>
                        <span className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                          {c ? <CategoryBadge name={c.name} color={c.color} /> : null}
                          <StatusBadge status={j.status} />
                        </span>
                      </span>
                      <Icon name="chevron" className="size-5 shrink-0 self-center text-muted" />
                    </Link>
                    {p?.address && !finished ? (
                      <a className="flex min-h-12 items-center justify-center gap-2 border-t border-line bg-subtle/60 text-sm font-semibold text-accent" target="_blank" rel="noopener noreferrer"
                        href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.address)}`}>
                        <Icon name="pin" className="size-4" />{t("directions")}
                      </a>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
        {byDay.size === 0 ? <EmptyState title={t("noJobs")}>{t("noJobsHint")}</EmptyState> : null}
      </div>
    </AppShell>
  );
}
