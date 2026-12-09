import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { AppShell } from "@/components/app-shell";
import { Button, PageHeader } from "@/components/ui";
import { takeInspection } from "@/app/hotels/quality-actions";
import { isManager, requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SyncStatus } from "../sync-status";
import { RoomTask, type RoomItem } from "./room-task";

type I18n = Record<string, string> | null;
const pick = (base: string, tr: I18n, locale: string) => (tr && typeof tr[locale] === "string" && tr[locale] ? tr[locale]! : base);

export default async function RoomTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const t = await getTranslations("staff");
  const locale = await getLocale();
  const supabase = await createSupabaseServerClient();
  const { data: job } = await supabase.from("jobs")
    .select("id, title, task_type, status, property_id, assignee_person_id, units(name, room_type), properties(name)").eq("id", id).maybeSingle();
  if (!job || !job.task_type) notFound();
  const mine = job.assignee_person_id === access.person_id;
  // Make sure the checklist exists while there's signal, so it can be ticked offline later.
  if ((mine || isManager(access)) && !["completed", "cancelled"].includes(job.status)) await supabase.rpc("start_checklist", { p_job: id });
  const [{ data: run }, { data: open }, { data: minutes }] = await Promise.all([
    supabase.from("checklist_runs").select("id, checklist_run_items(id, checked, value, checklist_template_items(section, section_i18n, label, label_i18n, requires_photo, position, reference_path))").eq("job_id", id).maybeSingle(),
    supabase.from("time_entries").select("id, started_at").eq("job_id", id).is("ended_at", null).is("archived_at", null).maybeSingle(),
    supabase.rpc("job_minutes_worked", { p_job: id }),
  ]);
  type Ri = { id: string; checked: boolean; value: string | null; checklist_template_items: { section: string; section_i18n: I18n; label: string; label_i18n: I18n; requires_photo: boolean; position: number; reference_path: string | null } };
  const runItems = ((run?.checklist_run_items ?? []) as unknown as Ri[]).sort((a, b) => a.checklist_template_items.position - b.checklist_template_items.position);
  const { data: atts } = runItems.length
    ? await supabase.from("attachments").select("entity_id, path").eq("entity_type", "checklist_run_item").in("entity_id", runItems.map((r) => r.id)).is("archived_at", null)
    : { data: [] };
  const paths = [...(atts ?? []).map((a) => a.path), ...runItems.map((r) => r.checklist_template_items.reference_path).filter(Boolean) as string[]];
  const { data: signed } = paths.length ? await supabase.storage.from("attachments").createSignedUrls(paths, 3600) : { data: [] };
  const url = new Map((signed ?? []).filter((s) => s.path && s.signedUrl).map((s) => [s.path!, s.signedUrl!]));
  const items: RoomItem[] = runItems.map((r) => ({
    runItemId: r.id, checked: r.checked, value: r.value,
    section: pick(r.checklist_template_items.section, r.checklist_template_items.section_i18n, locale),
    label: pick(r.checklist_template_items.label, r.checklist_template_items.label_i18n, locale),
    requiresPhoto: r.checklist_template_items.requires_photo,
    photoUrls: (atts ?? []).filter((a) => a.entity_id === r.id).map((a) => url.get(a.path)).filter(Boolean) as string[],
    referenceUrl: r.checklist_template_items.reference_path ? url.get(r.checklist_template_items.reference_path) ?? null : null,
  }));
  const unit = Array.isArray(job.units) ? job.units[0] : job.units;
  const prop = Array.isArray(job.properties) ? job.properties[0] : job.properties;

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/field/rooms", label: t("back") }} eyebrow={`${prop?.name ?? ""} · ${t(`type_${job.task_type}` as "type_departure")}`}
        title={`${t("room")} ${unit?.name ?? ""}`} description={unit?.room_type ?? undefined} testId="room-task-title" />
      <SyncStatus />
      {job.task_type === "inspection" && !mine && isManager(access) && ["unassigned", "scheduled", "accepted"].includes(job.status) ? (
        <form action={takeInspection} className="mb-4" data-testid="take-inspection">
          <input type="hidden" name="job_id" value={job.id} />
          <Button type="submit" size="lg">{t("takeInspection")}</Button>
        </form>
      ) : null}
      <RoomTask items={items} job={{
        id: job.id, propertyId: job.property_id, room: unit?.name ?? "", status: job.status, working: Boolean(open), mine,
        inspection: job.task_type === "inspection", minutesWorked: typeof minutes === "number" ? minutes : 0, startedAt: open?.started_at ?? null,
      }} />
    </AppShell>
  );
}
