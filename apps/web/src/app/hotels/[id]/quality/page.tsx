import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, EmptyState, LinkButton, PageHeader, Segmented, StatTile } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { rollUp, summarize, type QcGroup } from "@bg/core";
import { isoFromNow } from "@/lib/when";
import { takeInspection } from "../../quality-actions";

const RANGES = [7, 30, 90] as const;
type Named = { full_name: string } | { full_name: string }[] | null;
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

export default async function HotelQualityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ days?: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const wanted = (await searchParams).days;
  const days = RANGES.find((d) => String(d) === wanted) ?? 30;
  const supabase = await createSupabaseServerClient();
  const { data: hotel } = await supabase.from("properties").select("id, name, business_unit").eq("id", id).maybeSingle();
  if (!hotel || hotel.business_unit !== "hotel") notFound();
  const since = isoFromNow(-days);
  const [{ data: rows }, { data: waiting }, { data: hs }] = await Promise.all([
    supabase.from("inspections").select("id, score, passed, critical_failed, failed_items, inspected_at, room_type, reclean_job_id, units(name), attendant:people!inspections_attendant_id_fkey(full_name), inspector:people!inspections_inspector_id_fkey(full_name)")
      .eq("property_id", id).is("archived_at", null).gte("inspected_at", since).order("inspected_at", { ascending: false }).limit(2000),
    supabase.from("jobs").select("id, title, status, assignee_person_id, units(name), people!jobs_assignee_person_id_fkey(full_name)")
      .eq("property_id", id).eq("task_type", "inspection").in("status", ["unassigned", "scheduled", "accepted", "in_progress"]).is("archived_at", null).order("priority_rank").limit(100),
    supabase.from("hotel_settings").select("inspection_pass_score, inspection_rate").eq("property_id", id).maybeSingle(),
  ]);
  const list = (rows ?? []).map((r) => ({
    ...r, room: one(r.units as { name: string } | { name: string }[] | null)?.name ?? "",
    attendant: one(r.attendant as Named)?.full_name ?? null, inspector: one(r.inspector as Named)?.full_name ?? null,
    score: Number(r.score), roomType: r.room_type,
  }));
  const all = summarize("all", list);
  const recleans = list.filter((r) => r.reclean_job_id).length;
  const failures = list.filter((r) => !r.passed).slice(0, 20);

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}`, label: "Room board" }} eyebrow={hotel.name} title="Quality"
        description={`Inspection scores out of 100. Pass mark ${Number(hs?.inspection_pass_score ?? 90)}; ${hs?.inspection_rate ?? 100}% of cleans are spot-checked (change in Settings & rules).`}
        actions={<><Segmented label="Period" items={RANGES.map((d) => ({ href: `/hotels/${id}/quality?days=${d}`, label: `${d} days`, active: d === days }))} />
          <LinkButton href={`/hotels/${id}/settings`} variant="secondary" size="sm">Inspection rules</LinkButton></>} />

      <div className="mb-5 grid gap-3 sm:grid-cols-4" data-testid="qc-summary">
        <StatTile label="Inspections" value={all.count} testId="qc-count" />
        <StatTile label="Pass rate" value={all.count ? `${all.passRate}%` : "—"} tone={all.count && all.passRate < 90 ? "warn" : "default"} testId="qc-pass-rate" />
        <StatTile label="Average score" value={all.count ? all.avgScore : "—"} testId="qc-avg" />
        <StatTile label="Re-cleans" value={recleans} tone={recleans ? "warn" : "default"} testId="qc-recleans" />
      </div>

      <Card title="Waiting for inspection" padded={false} className="mb-5" testId="qc-waiting">
        {(waiting ?? []).length ? (
          <ul className="divide-y divide-line border-t border-line">
            {(waiting ?? []).map((j) => {
              const who = one(j.people as Named)?.full_name;
              return (
                <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                  <span><span className="font-semibold">Room {one(j.units as { name: string } | { name: string }[] | null)?.name}</span> · {j.title}{who ? <span className="text-muted"> · {who}</span> : null}</span>
                  {j.assignee_person_id === access.person_id
                    ? <LinkButton href={`/field/rooms/${j.id}`} size="sm">Open</LinkButton>
                    : <form action={takeInspection}><input type="hidden" name="job_id" value={j.id} /><button type="submit" className="text-sm font-semibold text-accent underline" aria-label={`Take inspection of room ${one(j.units as { name: string } | { name: string }[] | null)?.name}`}>Take and inspect</button></form>}
                </li>
              );
            })}
          </ul>
        ) : <div className="p-5"><EmptyState title="Nothing waiting">Finished cleans that need checking show here.</EmptyState></div>}
      </Card>

      <div className="mb-5 grid gap-5 lg:grid-cols-3">
        <Rollup title="By attendant" groups={rollUp(list, "attendant")} testId="qc-by-attendant" />
        <Rollup title="By inspector" groups={rollUp(list, "inspector")} testId="qc-by-inspector" />
        <Rollup title="By room type" groups={rollUp(list, "roomType")} testId="qc-by-room-type" />
      </div>

      <Card title="Recent failures" padded={false} testId="qc-failures">
        {failures.length ? (
          <ul className="divide-y divide-line border-t border-line">
            {failures.map((r) => (
              <li key={r.id} className="px-5 py-3 text-sm">
                <Link href={`/hotels/${id}/quality/${r.id}`} className="font-semibold text-accent underline">Room {r.room} · {r.score}</Link>
                {r.critical_failed ? <span className="ml-2"><Badge tone="bad">critical</Badge></span> : null}
                <span className="text-muted"> · {r.attendant ?? "Unknown"} · {new Date(r.inspected_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</span>
                <p className="mt-0.5">{(r.failed_items as { label: string }[]).map((f) => f.label).join("; ")}</p>
              </li>
            ))}
          </ul>
        ) : <div className="p-5"><EmptyState title="No failed inspections">In this period every inspected room passed.</EmptyState></div>}
      </Card>
    </AppShell>
  );
}

function Rollup({ title, groups, testId }: { title: string; groups: QcGroup[]; testId: string }) {
  return (
    <Card title={title} padded={false} testId={testId}>
      {groups.length ? (
        <table className="w-full border-t border-line text-sm">
          <thead><tr className="text-left text-xs uppercase tracking-wide text-muted"><th className="px-5 py-2">Name</th><th className="py-2">Inspected</th><th className="py-2">Pass</th><th className="py-2 pr-5">Avg</th></tr></thead>
          <tbody className="divide-y divide-line">
            {groups.map((g) => (
              <tr key={g.key} data-testid={`${testId}-${g.key}`}>
                <td className="px-5 py-2 font-semibold">{g.key}</td><td className="py-2">{g.count}</td>
                <td className={`py-2 ${g.passRate < 90 ? "text-warn" : ""}`}>{g.passRate}%</td><td className="py-2 pr-5">{g.avgScore}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="p-5 text-sm text-muted">No inspections yet.</p>}
    </Card>
  );
}
