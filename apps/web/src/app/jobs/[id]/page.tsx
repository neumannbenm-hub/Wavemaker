import Link from "next/link";
import { notFound } from "next/navigation";
import { localTime } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { DecisionCard } from "@/components/decision-card";
import { Badge, Card } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { decisionsFor } from "@/lib/server/decision-views";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AssignForms } from "./assign-forms";
import { FieldPanel } from "./field-panel";

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: job } = await supabase
    .from("jobs")
    .select("*, properties(id, name, timezone, address), units(name)")
    .eq("id", id)
    .maybeSingle();
  if (!job) notFound();
  const prop = Array.isArray(job.properties) ? job.properties[0] : job.properties;
  const unit = Array.isArray(job.units) ? job.units[0] : job.units;
  const tz = prop?.timezone ?? "America/New_York";
  const isAssignee = job.assignee_person_id === access.person_id;
  const isManager = access.is_owner || access.memberships.some((m) => ["gm", "hk_lead"].includes(m.role));

  const [decisions, { data: assignee }, { data: people }, { data: resOut }, { data: resIn }] = await Promise.all([
    decisionsFor(supabase, access, "job", job.id),
    job.assignee_person_id ? supabase.from("people").select("full_name").eq("id", job.assignee_person_id).maybeSingle() : Promise.resolve({ data: null }),
    isManager ? supabase.from("people").select("id, full_name, memberships(role)").eq("active", true).is("archived_at", null).order("full_name") : Promise.resolve({ data: [] }),
    job.reservation_out_id ? supabase.from("reservations").select("guest_name, guest_count, check_out").eq("id", job.reservation_out_id).maybeSingle() : Promise.resolve({ data: null }),
    job.reservation_in_id ? supabase.from("reservations").select("guest_name, guest_count, check_in").eq("id", job.reservation_in_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const fieldPeople = (people ?? []).filter((p) => (p.memberships ?? []).some((m: { role: string }) => ["cleaner", "maintenance", "contractor", "hk_lead"].includes(m.role)));
  const ws = new Date(job.window_start);
  const we = new Date(job.window_end);
  const fmt = (d: Date) => `${d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: tz })} ${localTime(d, tz)}`;

  return (
    <AppShell access={access}>
      <p className="mb-2 text-sm"><Link className="underline" href="/schedule">← Schedule</Link></p>
      <h1 className="text-2xl font-semibold" data-testid="job-title">{job.title || job.kind}</h1>
      <p className="mb-2 text-sm text-[var(--muted)]">
        <Link className="underline" href={`/properties/${prop?.id}`}>{prop?.name}</Link>{unit && unit.name !== "Whole home" ? ` · Room ${unit.name}` : ""} · {job.kind.replace("_", " ")}
      </p>
      <div className="mb-4 flex flex-wrap gap-2">
        <Badge tone={job.status === "unassigned" ? "warn" : job.status === "completed" ? "good" : "neutral"}>{job.status.replace("_", " ")}</Badge>
        {job.window_too_short ? <Badge tone="bad">Window shorter than the {job.estimated_minutes}-minute turnover</Badge> : null}
      </div>

      {decisions.length > 0 ? <div className="mb-4 space-y-3">{decisions.map((d) => <DecisionCard key={d.id} d={d} />)}</div> : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="When">
          <p className="text-sm">Window: <strong>{fmt(ws)}</strong> → <strong>{fmt(we)}</strong></p>
          <p className="text-sm">Estimated: {job.estimated_minutes} minutes</p>
          {job.checked_in_at ? <p className="text-sm">Checked in {fmt(new Date(job.checked_in_at))}</p> : null}
          {job.checked_out_at ? <p className="text-sm">Checked out {fmt(new Date(job.checked_out_at))}</p> : null}
          {resOut || resIn ? (
            <div className="mt-2 text-sm text-[var(--muted)]">
              {resOut ? <p>Leaving: {resOut.guest_name ?? "Guest"} ({resOut.guest_count ?? "?"} guests)</p> : null}
              {resIn ? <p>Arriving: {resIn.guest_name ?? "Guest"} ({resIn.guest_count ?? "?"} guests)</p> : <p>No one arriving next yet.</p>}
            </div>
          ) : null}
        </Card>
        <Card title="Assigned to">
          <p className="mb-3 text-sm" data-testid="job-assignee">{assignee?.full_name ?? "Nobody yet"}</p>
          {isManager && job.status !== "completed" ? (
            <AssignForms jobId={job.id} people={fieldPeople.map((p) => ({ id: p.id, name: p.full_name }))} currentId={job.assignee_person_id} />
          ) : null}
        </Card>
      </div>

      {isAssignee ? <FieldPanel jobId={job.id} status={job.status} /> : null}
      {job.notes ? <Card title="Notes" className="mt-4"><p className="whitespace-pre-wrap text-sm">{job.notes}</p></Card> : null}
    </AppShell>
  );
}
