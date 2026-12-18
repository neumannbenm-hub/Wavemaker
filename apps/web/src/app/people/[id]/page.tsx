import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { AvailabilityForm } from "@/components/availability-form";
import { Badge, Button, Card, Input, PageHeader } from "@/components/ui";
import { loadCategories } from "@/lib/server/categories";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { decideTimeOff, resendInvite, saveSkills, setUsesTimeClock } from "../actions";

function sinceYesterday() {
  return new Date(Date.now() - 86400_000).toISOString();
}

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAccess();
  const since = sinceYesterday();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: person } = await supabase.from("people").select("*").eq("id", id).maybeSingle();
  if (!person) notFound();
  const [{ data: rules }, { data: off }, { data: jobs }] = await Promise.all([
    supabase.from("availability_rules").select("weekday, start_time, end_time").eq("person_id", id).is("archived_at", null),
    supabase.from("time_off").select("id, starts_at, ends_at, reason, status").eq("person_id", id).is("archived_at", null).order("starts_at", { ascending: false }).limit(20),
    supabase.from("jobs").select("id, title, window_start, status").eq("assignee_person_id", id).gte("window_start", since).order("window_start").limit(10),
  ]);
  const isManager = access.is_owner || access.memberships.some((m) => ["gm", "hk_lead"].includes(m.role));
  const categories = await loadCategories(supabase);
  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/people", label: "People" }} title={person.full_name}
        description={[person.email, person.phone, person.employment_type].filter(Boolean).join(" · ")} />
      {access.is_owner && !person.user_id && person.kind === "human" ? (
        <div className="mb-5">
          <Card title="Not signed in yet" description={person.email ? `They haven't signed in yet. Send them a sign-in invitation at ${person.email}.` : "Add an email address to invite them."}>
            {person.email ? (
              <ActionForm action={resendInvite} submitLabel="Send sign-in invite" variant="secondary" testId="resend-invite">
                <input type="hidden" name="person_id" value={person.id} />
              </ActionForm>
            ) : null}
          </Card>
        </div>
      ) : null}
      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Skills">
          <p className="mb-2 flex flex-wrap gap-1">{(person.skills ?? []).map((s: string) => <Badge key={s}>{s}</Badge>)}</p>
          {access.is_owner ? (
            <ActionForm action={saveSkills}>
              <input type="hidden" name="person_id" value={person.id} />
              <Input name="skills" defaultValue={(person.skills ?? []).join(", ")} aria-label="Skills" />
              <p className="text-xs text-muted">Skills your work categories use: {[...new Set(categories.map((c) => c.skill).filter(Boolean))].join(", ") || "none yet"}.</p>
            </ActionForm>
          ) : null}
        </Card>
        <Card title="Day clock" description="People who use it clock in at the start of the day and out at the end, on their phone.">
          <p className="mb-2 text-sm" data-testid="uses-time-clock">{person.uses_time_clock ? <Badge tone="good">Uses the day clock</Badge> : <Badge>Doesn&apos;t use the day clock</Badge>}</p>
          {access.is_owner ? (
            <form action={setUsesTimeClock}>
              <input type="hidden" name="person_id" value={person.id} />
              <input type="hidden" name="on" value={person.uses_time_clock ? "no" : "yes"} />
              <Button type="submit" variant="secondary" size="sm">{person.uses_time_clock ? "Turn the day clock off" : "Turn the day clock on"}</Button>
            </form>
          ) : null}
        </Card>
        <Card title="Upcoming jobs">
          <ul className="space-y-1 text-sm">{(jobs ?? []).map((j) => <li key={j.id}><a className="link" href={`/jobs/${j.id}`}>{j.title}</a> · {new Date(j.window_start).toLocaleString()} · {j.status}</li>)}</ul>
          {(jobs ?? []).length === 0 ? <p className="text-sm text-muted">None.</p> : null}
        </Card>
        <Card title="Weekly availability">
          {isManager || person.id === access.person_id ? <AvailabilityForm personId={person.id} rules={rules ?? []} /> : null}
        </Card>
        <Card title="Time off">
          <ul className="space-y-2 text-sm" data-testid="time-off-list">
            {(off ?? []).map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-2">
                <span>{new Date(t.starts_at).toLocaleDateString()} → {new Date(new Date(t.ends_at).getTime() - 1).toLocaleDateString()}</span>
                <Badge tone={t.status === "approved" ? "good" : t.status === "denied" ? "bad" : "warn"}>{t.status}</Badge>
                {t.reason ? <span className="text-muted">{t.reason}</span> : null}
                {isManager && t.status === "requested" ? (
                  <form action={decideTimeOff} className="flex gap-1">
                    <input type="hidden" name="time_off_id" value={t.id} />
                    <Button type="submit" name="status" value="approved">Approve</Button>
                    <Button type="submit" name="status" value="denied" variant="secondary">Deny</Button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
          {(off ?? []).length === 0 ? <p className="text-sm text-muted">None.</p> : null}
        </Card>
      </div>
    </AppShell>
  );
}
