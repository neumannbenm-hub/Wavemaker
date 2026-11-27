import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { localDate, localTime, zonedTimeToUtc } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { Badge, Card } from "@/components/ui";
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

  return (
    <AppShell access={access} attentionCount={attention.length}>
      <h1 className="mb-4 text-2xl font-semibold">{t("home.welcome", { name: access.full_name })}</h1>
      <div className="grid gap-4 md:grid-cols-2">
        {isManager || attention.length > 0 ? (
          <Card title={<span className="flex items-center gap-2">Needs your attention <Badge tone={attention.length ? "bad" : "good"}>{attention.length}</Badge></span>}>
            <ul className="space-y-2 text-sm" data-testid="attention-list">
              {attention.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2">
                  <Link className="underline" href={a.href}>{a.title}</Link>
                  <Badge tone={a.urgency === "urgent" ? "bad" : a.urgency === "high" ? "warn" : "neutral"}>{a.urgency}</Badge>
                  {a.dueAt ? <span className="text-xs text-[var(--muted)]">due {new Date(a.dueAt).toLocaleString()}</span> : null}
                </li>
              ))}
              {attention.length === 0 ? <li className="text-[var(--muted)]">Nothing waiting on you.</li> : null}
            </ul>
          </Card>
        ) : null}
        <Card title={isManager ? "Today's schedule" : "My jobs today"}>
          <ul className="space-y-2 text-sm" data-testid="today-jobs">
            {myJobs.map((j) => {
              const p = Array.isArray(j.properties) ? j.properties[0] : j.properties;
              return (
                <li key={j.id} className="flex flex-wrap items-center gap-2">
                  <Link className="underline" href={`/jobs/${j.id}`}>{p?.name}</Link>
                  <span className="text-[var(--muted)]">{j.title} · {localTime(new Date(j.window_start), p?.timezone ?? TZ)}</span>
                  <Badge tone={j.status === "unassigned" ? "warn" : "neutral"}>{j.status.replace("_", " ")}</Badge>
                </li>
              );
            })}
            {myJobs.length === 0 ? <li className="text-[var(--muted)]">Nothing scheduled today.</li> : null}
          </ul>
          {isManager ? <p className="mt-3 text-sm"><Link className="underline" href="/schedule">Open the schedule</Link> · {(unassigned ?? []).length} upcoming jobs unassigned</p> : null}
        </Card>
        {isManager && (overdue ?? []).length > 0 ? (
          <Card title="Overdue">
            <ul className="space-y-1 text-sm">{(overdue ?? []).map((i) => <li key={i.id}>{i.title}</li>)}</ul>
          </Card>
        ) : null}
        <Card title={t("home.yourAccess")}>
          <ul className="space-y-2 text-sm" data-testid="memberships">
            {access.memberships.map((m, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <Badge>{t(`roles.${m.role}`)}</Badge>
                <span>{m.all_properties ? t("home.allProperties") : (m.property ?? m.property_group)}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title={t("home.properties")}>
          {properties && properties.length > 0 ? (
            <ul className="space-y-2 text-sm" data-testid="properties">
              {properties.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2">
                  <Link className="underline-offset-2 hover:underline" href={`/properties/${p.id}`}>{p.name}</Link>
                  <Badge>{p.business_unit}</Badge>
                  {p.status === "archived" ? <Badge tone="warn">{t("home.archived")}</Badge> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-[var(--muted)]">{t("home.noProperties")}</p>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
