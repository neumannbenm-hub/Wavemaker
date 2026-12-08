import { notFound } from "next/navigation";
import { localTime } from "@bg/core";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Button, Card, PageHeader } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AccessCodeList } from "@/app/properties/[id]/access-codes";
import { acceptJob, checkIn } from "@/app/jobs/[id]/field-actions";
import { completeJob } from "../../actions";
import { ProjectClockCard } from "@/components/time-clock";
import { Checklist, type ChecklistItemView } from "./checklist";
import { ProblemReport, type ProblemKind, type ReportedProblem } from "./problem-report";

const FIELD_SECTIONS = ["emergency", "cleaning", "appliances", "utilities", "amenities", "pool", "hot_tub"];

export default async function FieldJobPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: job } = await supabase.from("jobs").select("*, properties(id, name, address, timezone)").eq("id", id).maybeSingle();
  if (!job) notFound();
  const prop = Array.isArray(job.properties) ? job.properties[0] : job.properties;
  const tz = prop?.timezone ?? "America/New_York";
  const mine = job.assignee_person_id === access.person_id;

  const [{ data: run }, { data: codes }, { data: wifi }, { data: sections }, { data: problems }] = await Promise.all([
    supabase.from("checklist_runs").select("id, completed_at, checklist_run_items(id, checked, checklist_template_items(section, label, requires_photo, position))").eq("job_id", id).maybeSingle(),
    supabase.from("property_access_codes").select("id, kind, label, location, updated_at").eq("property_id", job.property_id).is("archived_at", null),
    supabase.from("property_access_info").select("wifi_network, wifi_password").eq("property_id", job.property_id).maybeSingle(),
    supabase.from("property_sections").select("section_key, title, fields, body_md").eq("property_id", job.property_id).in("section_key", FIELD_SECTIONS).order("position"),
    // Problems reported from this job (people other than managers see only their own).
    supabase.from("items").select("id, title, problem_kind, priority").eq("source_job_id", id).is("archived_at", null).order("created_at"),
  ]);
  const { data: problemAtts } = problems?.length
    ? await supabase.from("attachments").select("entity_id, path").eq("entity_type", "item").in("entity_id", problems.map((p) => p.id)).is("archived_at", null).order("created_at")
    : { data: [] };
  const problemPhotos = new Map<string, string[]>();
  for (const a of problemAtts ?? []) {
    const { data: s } = await supabase.storage.from("attachments").createSignedUrl(a.path, 600);
    if (s?.signedUrl) problemPhotos.set(a.entity_id, [...(problemPhotos.get(a.entity_id) ?? []), s.signedUrl]);
  }
  const reported: ReportedProblem[] = (problems ?? []).map((p) => ({
    id: p.id, title: p.title, kind: (p.problem_kind ?? "other") as ProblemKind, urgent: p.priority === "urgent", photoUrls: problemPhotos.get(p.id) ?? [],
  }));

  const runItems = (run?.checklist_run_items ?? []) as unknown as { id: string; checked: boolean; checklist_template_items: { section: string; label: string; requires_photo: boolean; position: number } }[];
  const { data: atts } = runItems.length
    ? await supabase.from("attachments").select("entity_id, path").eq("entity_type", "checklist_run_item").in("entity_id", runItems.map((r) => r.id)).is("archived_at", null)
    : { data: [] };
  const signed = new Map<string, string[]>();
  for (const a of atts ?? []) {
    const { data: s } = await supabase.storage.from("attachments").createSignedUrl(a.path, 600);
    if (s?.signedUrl) signed.set(a.entity_id, [...(signed.get(a.entity_id) ?? []), s.signedUrl]);
  }
  const items: ChecklistItemView[] = runItems
    .sort((a, b) => a.checklist_template_items.position - b.checklist_template_items.position)
    .map((r) => ({
      runItemId: r.id, section: r.checklist_template_items.section, label: r.checklist_template_items.label,
      requiresPhoto: r.checklist_template_items.requires_photo, checked: r.checked, photoUrls: signed.get(r.id) ?? [],
    }));

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/field", label: "My day" }} title={prop?.name} />
      <p className="-mt-4 mb-3 text-[15px] text-muted">{job.title || job.kind} · {localTime(new Date(job.window_start), tz)}–{localTime(new Date(job.window_end), tz)}</p>
      {prop?.address ? <p className="mb-4 text-sm"><a className="inline-flex min-h-10 items-center rounded-brand border border-line bg-card px-4 font-semibold text-accent" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(prop.address)}`}>Directions</a></p> : null}

      {mine && ["scheduled", "accepted"].includes(job.status) ? (
        <div className="mb-4 flex gap-2">
          {job.status === "scheduled" ? <form action={acceptJob}><input type="hidden" name="job_id" value={job.id} /><Button variant="secondary" size="lg" type="submit">Accept</Button></form> : null}
          <form action={checkIn}><input type="hidden" name="job_id" value={job.id} /><Button type="submit" size="lg" className="min-w-48">Check in</Button></form>
        </div>
      ) : null}

      {mine && ["scheduled", "accepted", "in_progress"].includes(job.status) ? <ProjectClockCard personId={access.person_id} jobId={job.id} categoryId={job.category_id} /> : null}
      <div className="space-y-5">
        {mine && job.status === "in_progress" ? (
          <Card title="Checklist">
            {items.length ? <Checklist items={items} jobId={job.id} propertyId={job.property_id} /> : <p className="text-sm text-muted">No checklist for this job.</p>}
            <ActionForm action={completeJob} submitLabel="Finish job (check out)" className="mt-4" testId="complete-form">
              <input type="hidden" name="job_id" value={job.id} />
            </ActionForm>
          </Card>
        ) : null}
        {job.status === "completed" ? <p className="rounded-brand bg-good-soft text-good font-semibold p-3 text-sm">This job is finished.</p> : null}

        <Card title="Getting in">
          {(codes ?? []).length ? (
            <AccessCodeList codes={(codes ?? []).map((c) => ({ id: c.id, kind: c.kind, kindLabel: c.kind.replace("_", " "), label: c.label, location: c.location, updatedAt: c.updated_at }))} />
          ) : <p className="text-sm text-muted">Codes appear here on days you have a job at this property.</p>}
          <p className="mt-3 rounded-brand bg-subtle p-3 text-sm">Wifi <strong>{wifi?.wifi_network ?? "—"}</strong> · Password <strong className="font-mono">{wifi?.wifi_password ?? "—"}</strong></p>
        </Card>

        {(sections ?? []).filter((s) => s.body_md || (s.fields as { value: string }[]).some((f) => f.value)).map((s) => (
          <Card key={s.section_key} title={s.title}>
            <dl className="space-y-1 text-sm">
              {(s.fields as { label: string; value: string }[]).filter((f) => f.value).map((f, i) => (
                <div key={i} className="flex justify-between gap-3"><dt className="text-muted">{f.label}</dt><dd className="text-right">{f.value}</dd></div>
              ))}
            </dl>
            {s.body_md ? <p className="mt-2 whitespace-pre-wrap text-[15px] leading-relaxed">{s.body_md}</p> : null}
          </Card>
        ))}

        <Card title="Supplies" description="Running low on something? Record what's left; a low count puts it on this property's order.">
          <a href={`/properties/${job.property_id}/supplies`} className="inline-flex min-h-10 items-center rounded-brand border border-line bg-card px-4 text-sm font-semibold text-accent">Count supplies</a>
        </Card>
        <ProblemReport jobId={job.id} propertyId={job.property_id} reported={reported} />
      </div>
    </AppShell>
  );
}
