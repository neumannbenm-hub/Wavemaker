import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, DataList, PageHeader } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Named = { full_name: string } | { full_name: string }[] | null;
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);
const when = (s: string) => new Date(s).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
const TABLE: Record<string, string> = { jobs: "Task", inspections: "Inspection", items: "Work order", units: "Room" };

export default async function InspectionDetailPage({ params }: { params: Promise<{ id: string; inspection: string }> }) {
  const access = await requireManager();
  const { id, inspection } = await params;
  if (![id, inspection].every((x) => /^[0-9a-f-]{36}$/.test(x))) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: ins } = await supabase.from("inspections")
    .select("*, units(name), properties(name), attendant:people!inspections_attendant_id_fkey(full_name), inspector:people!inspections_inspector_id_fkey(full_name)")
    .eq("id", inspection).eq("property_id", id).maybeSingle();
  if (!ins) notFound();
  const [{ data: run }, { data: wos }, { data: reclean }] = await Promise.all([
    supabase.from("checklist_runs").select("checklist_run_items(id, value, note, checklist_template_items(label, weight, critical, on_fail, position))").eq("job_id", ins.job_id).maybeSingle(),
    ins.work_order_ids.length ? supabase.from("items").select("id, title, status").in("id", ins.work_order_ids) : Promise.resolve({ data: [] as { id: string; title: string; status: string }[] }),
    ins.reclean_job_id ? supabase.from("jobs").select("id, title, status, notes").eq("id", ins.reclean_job_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const related = [ins.id, ins.job_id, ins.cleaned_job_id, ins.reclean_job_id, ...ins.work_order_ids].filter(Boolean) as string[];
  const { data: trail } = await supabase.from("audit_log").select("id, occurred_at, table_name, action, after, actor_person_id")
    .in("record_id", related).order("occurred_at").limit(200);
  const actorIds = [...new Set((trail ?? []).map((a) => a.actor_person_id).filter(Boolean) as string[])];
  const { data: actors } = actorIds.length ? await supabase.from("people").select("id, full_name").in("id", actorIds) : { data: [] };
  const actorName = new Map((actors ?? []).map((p) => [p.id, p.full_name]));
  type Ri = { id: string; value: string | null; note: string; checklist_template_items: { label: string; weight: number; critical: boolean; on_fail: string; position: number } };
  const items = ((run?.checklist_run_items ?? []) as unknown as Ri[]).sort((a, b) => a.checklist_template_items.position - b.checklist_template_items.position);
  const room = one(ins.units as { name: string } | { name: string }[] | null)?.name ?? "";

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}/quality`, label: "Quality" }} eyebrow={one(ins.properties as { name: string } | { name: string }[] | null)?.name ?? ""}
        title={`Inspection · room ${room}`} testId="inspection-title" />
      <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        <Card title={<span className="flex items-center gap-2">Result <span data-testid="inspection-result"><Badge tone={ins.passed ? "good" : "bad"}>{ins.passed ? "Passed" : "Failed"}</Badge></span>
          {ins.critical_failed ? <Badge tone="bad">critical item failed</Badge> : null}</span>}>
          <DataList testId="inspection-facts" items={[
            { label: "Score", value: `${Number(ins.score)} / 100 (pass mark ${Number(ins.pass_score)})` },
            { label: "Cleaned by", value: one(ins.attendant as Named)?.full_name ?? "—" },
            { label: "Inspected by", value: one(ins.inspector as Named)?.full_name ?? "—" },
            { label: "Room type", value: ins.room_type ?? "—" },
            { label: "Inspected", value: when(ins.inspected_at) },
            { label: "Checklist version", value: ins.template_version ? `v${ins.template_version}` : "—" },
          ]} />
          {reclean ? <p className="mt-4 text-sm" data-testid="inspection-reclean">Re-clean: <span className="font-semibold">{reclean.title}</span> ({reclean.status}) · {reclean.notes}</p> : null}
          {(wos ?? []).length ? (
            <ul className="mt-3 space-y-1 text-sm" data-testid="inspection-work-orders">
              {(wos ?? []).map((w) => <li key={w.id}><Link href={`/maintenance/${w.id}`} className="font-semibold text-accent underline">{w.title}</Link> <span className="text-muted">({w.status})</span></li>)}
            </ul>
          ) : null}
        </Card>
        <Card title="Items" padded={false} testId="inspection-items">
          <ul className="divide-y divide-line border-t border-line">
            {items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm">
                <span>{i.checklist_template_items.label}<span className="ml-2 text-xs text-muted">{Number(i.checklist_template_items.weight)} pt{i.checklist_template_items.critical ? " · critical" : ""}</span></span>
                <Badge tone={i.value === "fail" ? "bad" : "good"}>{i.value === "fail" ? "Fail" : "Pass"}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Card title="Audit trail" description="Every change to this inspection, its tasks and work orders, as recorded in the audit log." padded={false} className="mt-5" testId="inspection-trail">
        <ol className="divide-y divide-line border-t border-line">
          {(trail ?? []).map((a) => {
            const after = (a.after ?? {}) as Record<string, unknown>;
            return (
              <li key={a.id} className="px-5 py-2 text-sm">
                <span className="text-muted">{when(a.occurred_at)}</span> · {TABLE[a.table_name] ?? a.table_name} {a.action.toLowerCase()}
                {typeof after.title === "string" ? <> · {after.title}</> : null}
                {typeof after.status === "string" ? <> · <span className="font-semibold">{after.status}</span></> : null}
                {typeof after.score !== "undefined" ? <> · score {String(after.score)}</> : null}
                <span className="text-muted"> · {(a.actor_person_id && actorName.get(a.actor_person_id)) || "system"}</span>
              </li>
            );
          })}
        </ol>
      </Card>
    </AppShell>
  );
}
