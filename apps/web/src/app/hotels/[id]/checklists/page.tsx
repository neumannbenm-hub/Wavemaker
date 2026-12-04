import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Badge, Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { copyTemplate, newChecklistVersion, retireTemplateItem, saveTemplateItem, uploadReference } from "../../staff-admin-actions";

const TYPE: Record<string, string> = { departure: "Checkout clean", stayover: "Stayover", inspection: "Inspection", reclean: "Re-clean", deep_clean: "Deep clean", arrival: "Pre-arrival", room_move: "Room move" };
const ON_FAIL: Record<string, string> = { reclean: "Re-clean", work_order: "Work order", note: "Just note it" };
type I18n = Record<string, string> | null;

export default async function HotelChecklistsPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: hotel } = await supabase.from("properties").select("id, name, business_unit").eq("id", id).maybeSingle();
  if (!hotel || hotel.business_unit !== "hotel") notFound();
  const [{ data: templates }, { data: rooms }] = await Promise.all([
    supabase.from("checklist_templates").select("id, name, job_kind, task_type, room_type, property_id, version, checklist_template_items(id, position, section, section_i18n, label, label_i18n, requires_photo, reference_path, weight, critical, on_fail, archived_at)")
      .in("job_kind", ["hk_room", "inspection"]).not("task_type", "is", null).is("archived_at", null).or(`property_id.eq.${id},property_id.is.null`).order("task_type"),
    supabase.from("units").select("room_type").eq("property_id", id).is("archived_at", null),
  ]);
  // A version that has been used is frozen: changes go into a new version.
  const used = new Set<string>();
  await Promise.all((templates ?? []).map(async (t) => {
    const { count } = await supabase.from("checklist_runs").select("id", { count: "exact", head: true }).eq("template_id", t.id);
    if (count) used.add(t.id);
  }));
  const roomTypes = [...new Set((rooms ?? []).map((r) => r.room_type).filter(Boolean) as string[])].sort();
  const own = (templates ?? []).filter((t) => t.property_id === id);
  const general = (templates ?? []).filter((t) => !t.property_id);
  const refs = own.flatMap((t) => (t.checklist_template_items ?? []).map((i) => i.reference_path).filter(Boolean) as string[]);
  const { data: signed } = refs.length ? await supabase.storage.from("attachments").createSignedUrls(refs, 600) : { data: [] };
  const url = new Map((signed ?? []).filter((s) => s.path && s.signedUrl).map((s) => [s.path!, s.signedUrl!]));

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}/settings`, label: "Settings & rules" }} eyebrow={hotel.name} title="Room checklists"
        description="What attendants tick on their phones, per task and room type, in English and Spanish. A hotel's own copy (and a room-type copy) wins over the general one." />
      <Card title="Start from a general checklist" tone="cream" className="mb-5">
        <ActionForm action={copyTemplate} submitLabel="Make this hotel's copy" testId="copy-template-form" className="flex flex-wrap items-end gap-3 !space-y-0">
          <input type="hidden" name="property_id" value={id} />
          <Field label="Checklist"><Select name="template_id" className="w-full">{general.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
          <Field label="Only for room type (optional)"><Select name="room_type" defaultValue=""><option value="">All room types</option>{roomTypes.map((r) => <option key={r} value={r}>{r}</option>)}</Select></Field>
        </ActionForm>
      </Card>
      <div className="space-y-5" data-testid="hotel-checklists">
        {[...own, ...general].map((t) => {
          const items = (t.checklist_template_items ?? []).filter((i) => !i.archived_at).sort((a, b) => a.position - b.position);
          const canChange = Boolean(t.property_id) || access.is_owner;
          const frozen = used.has(t.id);
          const editable = canChange && !frozen;
          const scored = t.task_type === "inspection";
          return (
            <Card key={t.id} padded={false} title={<span className="flex flex-wrap items-center gap-2">{t.name}
              <Badge tone="info">{TYPE[t.task_type ?? ""] ?? t.task_type}</Badge>{t.room_type ? <Badge>{t.room_type}</Badge> : null}{t.property_id ? <Badge tone="brand">this hotel</Badge> : <Badge>general</Badge>}
              <Badge>v{t.version}</Badge>{frozen ? <Badge tone="warn">in use</Badge> : null}</span>}>
              {frozen && canChange ? (
                <div className="flex flex-wrap items-center gap-3 border-t border-line bg-cream/40 px-5 py-3 text-sm" data-testid={`version-${t.id}`}>
                  <span className="text-muted">This version has been used, so it stays exactly as it was. Start a new version to change it.</span>
                  <ActionForm action={newChecklistVersion} submitLabel="Start new version" variant="secondary" className="!space-y-0">
                    <input type="hidden" name="template_id" value={t.id} /><input type="hidden" name="property_id" value={id} />
                  </ActionForm>
                </div>
              ) : null}
              <ul className="divide-y divide-line border-t border-line">
                {items.map((i) => (
                  <li key={i.id} className="px-5 py-3">
                    {editable ? (
                      <ActionForm action={saveTemplateItem} submitLabel="Save" variant="secondary" className={`grid items-end gap-2 !space-y-0 ${scored ? "md:grid-cols-[1fr_1fr_1.5fr_1.5fr_auto_5rem_auto_9rem_auto]" : "md:grid-cols-[1fr_1fr_1.5fr_1.5fr_auto_auto]"}`}>
                        <input type="hidden" name="id" value={i.id} /><input type="hidden" name="template_id" value={t.id} /><input type="hidden" name="property_id" value={id} />
                        <input type="hidden" name="position" value={i.position} />
                        <Field label="Section"><Input name="section" defaultValue={i.section} /></Field>
                        <Field label="Section (Spanish)"><Input name="section_es" defaultValue={(i.section_i18n as I18n)?.es ?? ""} /></Field>
                        <Field label="Item"><Input name="label" defaultValue={i.label} required /></Field>
                        <Field label="Item (Spanish)"><Input name="label_es" defaultValue={(i.label_i18n as I18n)?.es ?? ""} aria-label={`Spanish: ${i.label}`} /></Field>
                        <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" name="requires_photo" defaultChecked={i.requires_photo} /> Photo</label>
                        <ScoreFields scored={scored} weight={i.weight} critical={i.critical} onFail={i.on_fail} label={i.label} />
                      </ActionForm>
                    ) : <p className="text-sm">{i.section ? `${i.section} · ` : ""}{i.label} <span className="text-muted">/ {(i.label_i18n as I18n)?.es ?? "—"}</span>{i.requires_photo ? <Badge tone="warn" className="ml-2">photo</Badge> : null}
                      {scored ? <span className="ml-2 text-xs text-muted" data-testid="item-scoring">weight {Number(i.weight)}{i.critical ? " · critical" : ""} · on fail: {ON_FAIL[i.on_fail] ?? i.on_fail}</span> : null}</p>}
                    {t.property_id && editable ? (
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        {i.reference_path && url.get(i.reference_path) ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={url.get(i.reference_path)} alt="Reference" className="h-12 w-12 rounded-brand object-cover ring-1 ring-line" />
                        ) : null}
                        <ActionForm action={uploadReference} submitLabel="Set reference photo" variant="secondary" className="flex items-center gap-2 !space-y-0">
                          <input type="hidden" name="id" value={i.id} /><input type="hidden" name="property_id" value={id} />
                          <Input name="file" type="file" accept="image/*" aria-label={`Reference photo for ${i.label}`} className="!min-h-9 py-1 text-sm" />
                        </ActionForm>
                        <form action={retireTemplateItem}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="property_id" value={id} /><Button size="sm" variant="ghost" type="submit">Remove item</Button></form>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
              {editable ? (
                <div className="border-t border-line p-5">
                  <ActionForm action={saveTemplateItem} submitLabel="Add item" testId={`add-item-${t.id}`} className="grid items-end gap-2 !space-y-0 md:grid-cols-[1fr_1.5fr_1.5fr_auto_auto]">
                    {scored ? null : <><input type="hidden" name="weight" value="1" /><input type="hidden" name="on_fail" value="reclean" /></>}
                    <input type="hidden" name="id" value="" /><input type="hidden" name="template_id" value={t.id} /><input type="hidden" name="property_id" value={id} />
                    <input type="hidden" name="position" value={(items.at(-1)?.position ?? 0) + 10} /><input type="hidden" name="section_es" value="" />
                    <Field label="Section"><Input name="section" defaultValue={items.at(-1)?.section ?? ""} /></Field>
                    <Field label="New item"><Input name="label" required /></Field>
                    <Field label="New item (Spanish)"><Input name="label_es" /></Field>
                    <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" name="requires_photo" /> Photo</label>
                    {scored ? <ScoreFields scored weight={1} critical={false} onFail="reclean" label="new item" /> : null}
                  </ActionForm>
                </div>
              ) : null}
            </Card>
          );
        })}
      </div>
    </AppShell>
  );
}

/** Inspection items carry points, a "critical" flag and what a failure does. Other checklists keep the defaults. */
function ScoreFields({ scored, weight, critical, onFail, label }: { scored: boolean; weight: number; critical: boolean; onFail: string; label: string }) {
  if (!scored) return <><input type="hidden" name="weight" value={String(weight)} /><input type="hidden" name="on_fail" value={onFail} />{critical ? <input type="hidden" name="critical" value="on" /> : null}</>;
  return (
    <>
      <Field label="Points"><Input name="weight" type="number" min={0} max={100} step={0.5} defaultValue={String(weight)} aria-label={`Points: ${label}`} /></Field>
      <label className="flex items-center gap-1 pb-2 text-sm" title="Failing this item fails the room whatever the score"><input type="checkbox" name="critical" defaultChecked={critical} aria-label={`Critical: ${label}`} /> Critical</label>
      <Field label="If it fails"><Select name="on_fail" defaultValue={onFail} aria-label={`If it fails: ${label}`}>
        {Object.entries(ON_FAIL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </Select></Field>
    </>
  );
}
