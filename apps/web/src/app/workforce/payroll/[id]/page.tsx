import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { DecisionCard } from "@/components/decision-card";
import { Badge, Button, Card, EmptyState, Notice, PageHeader, StatTile } from "@/components/ui";
import { requireOwner } from "@/lib/access";
import { decisionsFor } from "@/lib/server/decision-views";
import { requestDecision } from "@/lib/server/decisions";
import { computePayroll } from "@/lib/server/workforce";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { approvePayPeriod } from "../../actions";

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const hrs = (m: number) => (Math.round((m / 60) * 100) / 100).toLocaleString("en-US");
const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export default async function PayPeriodPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireOwner();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: period } = await supabase.from("pay_periods").select("*").eq("id", id).maybeSingle();
  if (!period) notFound();
  const { data: people } = await supabase.from("people").select("id, full_name, employment_type");
  const person = new Map((people ?? []).map((p) => [p.id, p]));
  const open = period.status === "open";

  let lines: { personId: string; employmentType: string | null; jobs: number; minutes: number; amount: number; basis: string }[] = [];
  let exceptions: Awaited<ReturnType<typeof computePayroll>>["exceptions"] = [];
  let jobTitles = new Map<string, string>();
  let shiftDays = new Map<string, string>();
  if (open) {
    const pr = await computePayroll(supabase, period);
    lines = pr.lines.map((l) => ({ personId: l.personId, employmentType: person.get(l.personId)?.employment_type ?? null, jobs: l.jobs, minutes: l.minutes, amount: l.amount, basis: l.basis }));
    exceptions = pr.exceptions;
    jobTitles = new Map(pr.jobs.map((j) => [j.id, j.propertyName]));
    shiftDays = new Map(pr.shifts.map((sh) => [sh.id, sh.day]));
    // Exceptions are a decision on this pay period: approve as is, or fix first.
    if (exceptions.length > 0) {
      const firstJob = pr.jobs.find((j) => exceptions.some((e) => e.jobId === j.id)) ?? pr.jobs[0];
      if (firstJob) {
        await requestDecision(supabase, {
          kind: "payroll_exceptions",
          title: `Payroll ${fmt(period.starts_on)} – ${fmt(period.ends_on)}: ${exceptions.length} ${exceptions.length === 1 ? "item needs" : "items need"} a look`,
          context: exceptions.map((e) => `• ${e.message}`).join("\n"),
          recommendation: "Fix missing rates or times first if you can; otherwise approve as is (jobs without a rate are paid $0).",
          options: [{ id: "approve", label: "Approve as is", type: "approve" }, { id: "fix", label: "I'll fix them first", type: "reject" }],
          homeEntityType: "pay_period", homeEntityId: period.id, propertyId: firstJob.propertyId,
          dedupeKey: `payroll_exceptions:${period.id}`,
        }).catch(() => null);
      }
    } else {
      // Everything was fixed: withdraw an open exceptions decision.
      const { data: stale } = await supabase.from("decisions").select("id").eq("home_entity_type", "pay_period").eq("home_entity_id", period.id).eq("status", "open");
      for (const d of stale ?? []) await supabase.rpc("cancel_decision", { p_decision: d.id, p_reason: "No payroll exceptions remain." });
    }
  } else {
    const { data } = await supabase.from("payroll_lines").select("person_id, employment_type, jobs, minutes, amount, pay_basis").eq("pay_period_id", id);
    lines = (data ?? []).map((l) => ({ personId: l.person_id, employmentType: l.employment_type, jobs: l.jobs, minutes: l.minutes, amount: Number(l.amount), basis: l.pay_basis }));
  }
  const decisions = await decisionsFor(supabase, access, "pay_period", period.id);
  const total = lines.reduce((a, l) => ({ minutes: a.minutes + l.minutes, amount: a.amount + l.amount, jobs: a.jobs + l.jobs }), { minutes: 0, amount: 0, jobs: 0 });

  return (
    <>
      <PageHeader back={{ href: "/workforce/payroll", label: "Payroll" }} eyebrow="Pay period" testId="period-title"
        title={`${fmt(period.starts_on)} – ${fmt(period.ends_on)}`}
        actions={!open ? (
          <div className="flex flex-wrap gap-2">
            <form action={`/workforce/payroll/${period.id}/export`} method="post">
              <Button type="submit" data-testid="export-csv">Export CSV</Button>
            </form>
            <form action={`/workforce/payroll/${period.id}/hours`} method="post">
              <Button type="submit" variant="secondary" data-testid="export-hours">Hours by day (CSV)</Button>
            </form>
          </div>
        ) : null}>
        <Badge tone={open ? "warn" : period.status === "exported" ? "good" : "info"}>{period.status}</Badge>
        {period.exported_at ? <span className="ml-2 text-sm text-muted">Last exported {new Date(period.exported_at).toLocaleString()}</span> : null}
      </PageHeader>

      <div className="mb-6 grid grid-cols-3 gap-3">
        <StatTile label="People" value={lines.length} />
        <StatTile label="Hours" value={hrs(total.minutes)} hint={`${total.jobs} jobs`} />
        <StatTile label="Pay" value={money(Math.round(total.amount * 100) / 100)} testId="payroll-total" />
      </div>

      {decisions.length > 0 ? <div className="mb-5 space-y-3">{decisions.map((d) => <DecisionCard key={d.id} d={d} />)}</div> : null}

      {open && exceptions.length > 0 ? (
        <Card title={`Needs a look (${exceptions.length})`} tone="warn" className="mb-5" testId="payroll-exceptions">
          <ul className="space-y-1 text-sm">
            {exceptions.map((e, i) => {
              const who = e.personId ? person.get(e.personId)?.full_name ?? "Someone" : null;
              const day = e.shiftId ? shiftDays.get(e.shiftId) : undefined;
              return (
                <li key={i}>
                  {e.kind === "open_shift" && day ? <Link className="link" href={`/workforce/timeclock?from=${day}&to=${day}`}>{who}</Link>
                    : e.kind === "no_hourly_rate" || e.kind === "no_clocked_hours" ? <Link className="link" href={`/people/${e.personId}`}>{who}</Link>
                    : e.jobId ? <Link className="link" href={`/jobs/${e.jobId}`}>{jobTitles.get(e.jobId) ?? "Job"}</Link> : who}
                  : {e.message}
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
      {open && exceptions.length === 0 && lines.length > 0 ? (
        <Card title="Ready to approve" tone="cream" className="mb-5">
          <p className="mb-3 text-sm">Nothing needs a look. Approving freezes these hours and amounts; jobs finished later go in the next period.</p>
          <ActionForm action={approvePayPeriod} submitLabel="Approve payroll" testId="approve-form"><input type="hidden" name="period_id" value={period.id} /></ActionForm>
        </Card>
      ) : null}
      {!open ? <div className="mb-5"><Notice tone="info">Approved {period.approved_at ? new Date(period.approved_at).toLocaleString() : ""}. These amounts are frozen.</Notice></div> : null}

      <Card title={open ? "Hours and pay so far" : "Approved hours and pay"} padded={false}>
        {lines.length ? (
          <table className="data border-t border-line" data-testid="payroll-lines">
            <thead><tr><th>Person</th><th>Type</th><th>Paid for</th><th className="text-right">Jobs</th><th className="text-right">Hours</th><th className="text-right">Pay</th></tr></thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.personId}>
                  <td><Link className="link" href={`/people/${l.personId}`}>{person.get(l.personId)?.full_name ?? "Unknown"}</Link></td>
                  <td>{l.employmentType ? <Badge tone={l.employmentType === "contractor" ? "violet" : "info"}>{l.employmentType}</Badge> : "—"}</td>
                  <td data-testid="pay-basis">{l.basis === "day_clock" ? <Badge tone="good">Clocked hours</Badge> : "Jobs"}</td>
                  <td className="text-right">{l.jobs}</td><td className="text-right">{hrs(l.minutes)}</td><td className="text-right font-semibold">{money(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="p-5"><EmptyState title="No completed jobs in this period yet" /></div>}
      </Card>
      {lines.some((l) => l.basis === "day_clock") ? (
        <p className="mt-3 text-sm text-muted">People on the day clock are paid for the hours between clocking in and clocking out, so driving between jobs is paid. Their jobs are counted but not paid a second time.</p>
      ) : null}
    </>
  );
}
