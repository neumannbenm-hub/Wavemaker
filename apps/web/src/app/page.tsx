import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { localDate, localTime, zonedTimeToUtc } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, EmptyState, LinkButton, PageHeader, StatTile, StatusBadge } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { attentionItems } from "@/lib/server/attention";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const TZ = "America/New_York";

export default async function HomePage() {
  const access = await requireAccess();
  const t = await getTranslations();
  const supabase = await createSupabaseServerClient();
  const isManager = access.is_owner || access.memberships.some((m) => ["gm", "hk_lead"].includes(m.role));
  const dayStart = zonedTimeToUtc(localDate(new Date(), TZ), "00:00", TZ);
  const dayEnd = new Date(dayStart.getTime() + 36 * 3600_000);

  const [attention, { data: properties }, { data: todayJobs }, { data: unassigned }, { data: overdue }] = await Promise.all([
    attentionItems(supabase, access),
    supabase.from("properties").select("id, name, business_unit, status").order("business_unit").order("name"),
    supabase.from("jobs").select("id, title, status, window_start, assignee_person_id, properties(name, timezone)")
      .is("archived_at", null).neq("status", "cancelled").gte("window_start", dayStart.toISOString()).lt("window_start", dayEnd.toISOString()).order("window_start"),
    isManager ? supabase.from("jobs").select("id", { count: "exact" }).eq("status", "unassigned").is("archived_at", null).gte("window_start", new Date().toISOString()) : Promise.resolve({ data: [] }),
    isManager ? supabase.from("items").select("id, title, due_at").is("archived_at", null).not("status", "in", "(done,cancelled)").lt("due_at", new Date().toISOString()).limit(10) : Promise.resolve({ data: [] }),
  ]);
  const myJobs = (todayJobs ?? []).filter((j) => isManager || j.assignee_person_id === access.person_id);

  const fmtDue = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: TZ });
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: TZ });
  const unassignedCount = (unassigned ?? []).length;
  const overdueCount = (overdue ?? []).length;

  return (
    <AppShell access={access} attentionCount={attention.length}>
      <PageHeader eyebrow={today} title={t("home.welcome", { name: access.full_name })}
        actions={isManager ? <><LinkButton href="/schedule" variant="secondary">Open schedule</LinkButton><LinkButton href="/jobs/new">New job</LinkButton></> : null} />

      {isManager ? (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Needs you" value={attention.length} tone={attention.length ? "bad" : "good"} hint={attention.length ? "decisions waiting" : "all clear"} />
          <StatTile label="Jobs today" value={myJobs.length} href="/schedule?view=day" />
          <StatTile label="Unassigned" value={unassignedCount} tone={unassignedCount ? "warn" : "default"} href="/schedule" hint="upcoming jobs" />
          <StatTile label="Overdue" value={overdueCount} tone={overdueCount ? "bad" : "default"} hint="open items" />
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          {isManager || attention.length > 0 ? (
            <Card title={<span className="flex items-center gap-2">Needs your attention <Badge tone={attention.length ? "bad" : "good"}>{attention.length}</Badge></span>}
              description="Each one opens on the record it's about.">
              <ul className="divide-y divide-line" data-testid="attention-list">
                {attention.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                    <Link className="link font-semibold" href={a.href}>{a.title}</Link>
                    <span className="flex items-center gap-2">
                      {a.dueAt ? <span className="text-xs text-muted">due {fmtDue(a.dueAt)}</span> : null}
                      <Badge tone={a.urgency === "urgent" ? "bad" : a.urgency === "high" ? "warn" : "neutral"}>{a.urgency}</Badge>
                    </span>
                  </li>
                ))}
              </ul>
              {attention.length === 0 ? <EmptyState title="Nothing waiting on you">New decisions will show up here.</EmptyState> : null}
            </Card>
          ) : null}
          <Card title={isManager ? "Today's schedule" : "My jobs today"} action={isManager ? <Link className="link text-sm font-semibold" href="/schedule">Full schedule</Link> : null}>
            <ul className="divide-y divide-line" data-testid="today-jobs">
              {myJobs.map((j) => {
                const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
                return (
                  <li key={j.id} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                    <span className="w-24 shrink-0 whitespace-nowrap font-display text-lg">{localTime(new Date(j.window_start), p?.timezone ?? TZ)}</span>
                    <span className="min-w-0 flex-1">
                      <Link className="link block truncate font-semibold" href={`/jobs/${j.id}`}>{p?.name}</Link>
                      <span className="block truncate text-sm text-muted">{j.title}</span>
                    </span>
                    <StatusBadge status={j.status} />
                  </li>
                );
              })}
            </ul>
            {myJobs.length === 0 ? <EmptyState title="Nothing scheduled today" /> : null}
          </Card>
          {isManager && overdueCount > 0 ? (
            <Card title="Overdue" tone="warn">
              <ul className="space-y-1 text-sm">{(overdue ?? []).map((i) => <li key={i.id}>{i.title}</li>)}</ul>
            </Card>
          ) : null}
        </div>

        <div className="space-y-5 lg:col-span-2">
          <Card title={t("home.properties")} action={<Link className="link text-sm font-semibold" href="/properties">All</Link>}>
            {properties && properties.length > 0 ? (
              <ul className="divide-y divide-line" data-testid="properties">
                {properties.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                    <Link className="link truncate" href={`/properties/${p.id}`}>{p.name}</Link>
                    <span className="flex gap-1.5">
                      <Badge tone={p.business_unit === "hotel" ? "violet" : "info"}>{p.business_unit === "hotel" ? "Hotel" : "Rental"}</Badge>
                      {p.status === "archived" ? <Badge tone="warn">{t("home.archived")}</Badge> : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title={t("home.noProperties")} />
            )}
          </Card>
          <Card title={t("home.yourAccess")} tone="cream">
            <ul className="space-y-2 text-sm" data-testid="memberships">
              {access.memberships.map((m, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <Badge tone="brand">{t(`roles.${m.role}`)}</Badge>
                  <span>{m.all_properties ? t("home.allProperties") : (m.property ?? m.property_group)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
