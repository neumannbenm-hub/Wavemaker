import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { PropertyTabs } from "@/components/property-tabs";
import { ActionForm } from "@/components/action-form";
import { Badge, Button, Card, DataList, Input, Notice, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { BASIC_FIELDS, CODE_KINDS, missingInfo, type SectionField } from "@/lib/property-fields";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  archiveAccessCode, archiveProperty, saveAccessCode, updateBasics, updateSection, updateWifi,
} from "../actions";
import { AccessCodeList } from "./access-codes";

const KIND_LABEL = Object.fromEntries(CODE_KINDS) as Record<string, string>;

function clock(v: string): string {
  const [h, m] = v.split(":").map(Number);
  if (h === undefined || Number.isNaN(h)) return v;
  return `${((h + 11) % 12) + 1}:${String(m ?? 0).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

export default async function PropertyPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const access = await requireAccess();
  const { id } = await params;
  const { created } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();

  const { data: property } = await supabase.from("properties").select("*, property_groups(name)").eq("id", id).maybeSingle();
  if (!property) notFound();

  const [{ data: sections }, { data: codes }, { data: wifi }, { data: reveals }] = await Promise.all([
    supabase.from("property_sections").select("*").eq("property_id", id).is("archived_at", null).order("position"),
    supabase.from("property_access_codes").select("id, kind, label, location, updated_at").eq("property_id", id).is("archived_at", null).order("kind"),
    supabase.from("property_access_info").select("wifi_network, wifi_password").eq("property_id", id).maybeSingle(),
    supabase.from("access_code_reveals").select("id, revealed_at, person_id, agent_run_id, code_id").eq("property_id", id).order("revealed_at", { ascending: false }).limit(10),
  ]);

  const isManager = access.is_owner || access.memberships.some((m) => m.role === "gm" && (m.all_properties || m.property === property.name || m.property_group === (Array.isArray(property.property_groups) ? property.property_groups[0]?.name : property.property_groups?.name)));
  const archived = property.status === "archived";
  const canEdit = isManager && !archived;
  const group = Array.isArray(property.property_groups) ? property.property_groups[0] : property.property_groups;
  const typedSections = (sections ?? []).map((s) => ({ ...s, fields: (s.fields as unknown as SectionField[]) ?? [] }));
  const missing = canEdit ? missingInfo(property as unknown as Record<string, unknown>, typedSections) : [];

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/properties", label: "Properties" }} testId="property-name" title={property.name}
        eyebrow={group?.name ?? (property.business_unit === "hotel" ? "Hotel" : "Rental")}
        description={[property.address, property.aliases?.length ? `also called ${property.aliases.join(", ")}` : null].filter(Boolean).join(" · ")}>
        <div className="flex flex-wrap gap-2">
          <Badge tone={property.business_unit === "hotel" ? "violet" : "info"}>{property.business_unit === "hotel" ? "Hotel" : "Rental"}</Badge>
          {property.pms_system ? <Badge>{property.pms_system}{property.pms_property_id ? ` #${property.pms_property_id}` : " (not linked)"}</Badge> : <Badge tone="warn">Booking system not linked</Badge>}
          {archived ? <Badge tone="warn">Archived (read-only)</Badge> : null}
        </div>
        {created ? <div className="mt-3"><Notice>Property created. Fill in the sections below and add its access codes.</Notice></div> : null}
      </PageHeader>
      <PropertyTabs id={property.id} manager={isManager} />

      {missing.length > 0 ? (
        <Card tone="warn" title={`Missing information (${missing.length})`} description="Fill these in so staff have what they need on site." className="mb-5">
          <ul className="flex flex-wrap gap-2 text-sm" data-testid="missing-info">
            {missing.map((m) => <li key={m}><Badge tone="warn">{m}</Badge></li>)}
          </ul>
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="At a glance" className="lg:col-span-2">
          <dl className="grid grid-cols-1 gap-x-8 text-sm sm:grid-cols-2" data-testid="basics">
            {BASIC_FIELDS.map((f) => {
              const v = (property as Record<string, unknown>)[f.key];
              return (
                <div key={f.key} className="flex items-baseline justify-between gap-3 border-b border-line py-2">
                  <dt className="text-muted">{f.label}</dt>
                  <dd className="text-right font-semibold">
                    {f.type === "url" && typeof v === "string" ? <a href={v} target="_blank" rel="noopener noreferrer" className="link">Open</a> : f.type === "time" && typeof v === "string" ? clock(v) : show(v)}
                  </dd>
                </div>
              );
            })}
          </dl>
          {canEdit ? (
            <details className="panel mt-4">
              <summary>Edit basics</summary>
              <ActionForm action={updateBasics} className="mt-3">
                <input type="hidden" name="property_id" value={property.id} />
                <label className="block text-sm">Also called (comma separated)
                  <Input name="aliases" defaultValue={(property.aliases ?? []).join(", ")} />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  {BASIC_FIELDS.map((f) => {
                    const v = (property as Record<string, unknown>)[f.key];
                    if (f.type === "bool") {
                      return (
                        <label key={f.key} className="block text-sm">{f.label}
                          <Select name={f.key} defaultValue={v === true ? "yes" : v === false ? "no" : ""} className="w-full">
                            <option value="">Not set</option><option value="yes">Yes</option><option value="no">No</option>
                          </Select>
                        </label>
                      );
                    }
                    return (
                      <label key={f.key} className="block text-sm">{f.label}
                        <Input name={f.key} type={f.type === "time" ? "time" : f.type === "url" ? "url" : "text"}
                          inputMode={f.type === "int" || f.type === "decimal" ? "decimal" : undefined}
                          defaultValue={v === null || v === undefined ? "" : String(v).slice(0, f.type === "time" ? 5 : undefined)} />
                      </label>
                    );
                  })}
                </div>
              </ActionForm>
            </details>
          ) : null}
        </Card>

        <div className="space-y-5">
          <Card title="Access codes" description="Encrypted. Every reveal is logged.">
            {(codes ?? []).length > 0 ? (
              <AccessCodeList codes={(codes ?? []).map((c) => ({ id: c.id, kind: c.kind, kindLabel: KIND_LABEL[c.kind] ?? c.kind, label: c.label, location: c.location, updatedAt: c.updated_at }))} />
            ) : (
              <p className="text-sm text-muted" data-testid="no-codes">
                {isManager ? "No codes yet." : "Codes appear here on days you have a job at this property."}
              </p>
            )}
            {canEdit ? (
              <details className="panel mt-3">
                <summary>Add or change a code</summary>
                <ActionForm action={saveAccessCode} className="mt-3" testId="code-form">
                  <input type="hidden" name="property_id" value={property.id} />
                  <label className="block text-sm">Replace an existing code (optional)
                    <Select name="code_id" defaultValue="" className="w-full">
                      <option value="">Add a new code</option>
                      {(codes ?? []).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                    </Select>
                  </label>
                  <label className="block text-sm">Type
                    <Select name="kind" defaultValue="guest_door" className="w-full">
                      {CODE_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </Select>
                  </label>
                  <label className="block text-sm">Name<Input name="label" required maxLength={120} placeholder="e.g. Front door" /></label>
                  <label className="block text-sm">Where (optional)<Input name="location" maxLength={200} placeholder="e.g. Side door, Yale lock" /></label>
                  <label className="block text-sm">Code<Input name="code" required maxLength={200} autoComplete="off" type="password" /></label>
                </ActionForm>
                {(codes ?? []).length > 0 ? (
                  <form action={archiveAccessCode} className="mt-3 flex flex-wrap items-center gap-2">
                    <input type="hidden" name="property_id" value={property.id} />
                    <Select name="code_id" aria-label="Code to remove">
                      {(codes ?? []).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                    </Select>
                    <Button variant="secondary" type="submit">Remove code</Button>
                  </form>
                ) : null}
              </details>
            ) : null}
            {isManager && (reveals ?? []).length > 0 ? (
              <p className="mt-3 text-xs text-muted">Last revealed {new Date(reveals![0]!.revealed_at).toLocaleString()} ({reveals!.length} recent reveals)</p>
            ) : null}
          </Card>

          <Card title="Wifi">
            <DataList items={[
              { label: "Network", value: wifi?.wifi_network ?? "—" },
              { label: "Password", value: <span className="font-mono">{wifi?.wifi_password ?? "—"}</span> },
            ]} />
            {canEdit ? (
              <details className="panel mt-3">
                <summary>Edit wifi</summary>
                <ActionForm action={updateWifi} className="mt-3">
                  <input type="hidden" name="property_id" value={property.id} />
                  <label className="block text-sm">Network<Input name="wifi_network" defaultValue={wifi?.wifi_network ?? ""} /></label>
                  <label className="block text-sm">Password (leave blank to keep)<Input name="wifi_password" autoComplete="off" /></label>
                </ActionForm>
              </details>
            ) : null}
          </Card>
        </div>
      </div>

      <h2 className="mb-3 mt-8 text-xl">Property information</h2>
      <div className="grid gap-5 md:grid-cols-2" data-testid="sections">
        {typedSections.map((s) => (
          <Card key={s.id} title={<span className="flex items-center gap-2">{s.title}{s.audience === "managers" ? <Badge tone="violet">Managers only</Badge> : null}</span>}>
            {s.fields.filter((f) => f.value).length > 0 ? (
              <dl className="space-y-1 text-sm">
                {s.fields.filter((f) => f.value).map((f, i) => (
                  <div key={i} className="flex items-baseline justify-between gap-3 border-b border-line py-2">
                    <dt className="text-muted">{f.label}</dt><dd className="text-right font-semibold">{f.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {s.body_md ? <p className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed">{s.body_md}</p> : null}
            {!s.body_md && s.fields.every((f) => !f.value) ? <p className="text-sm text-muted">Nothing here yet.</p> : null}
            {canEdit ? (
              <details className="panel mt-3">
                <summary>Edit {s.title}</summary>
                <ActionForm action={updateSection} className="mt-3" testId={`section-form-${s.section_key}`}>
                  <input type="hidden" name="section_id" value={s.id} />
                  <input type="hidden" name="property_id" value={property.id} />
                  <label className="block text-sm">Who can see this
                    <Select name="audience" defaultValue={s.audience} className="w-full">
                      <option value="field">Everyone working at this property</option>
                      <option value="managers">Managers only</option>
                    </Select>
                  </label>
                  {[...s.fields, { label: "", value: "" }, { label: "", value: "" }].map((f, i) => (
                    <div key={i} className="grid grid-cols-2 gap-2">
                      <Input name="field_label" defaultValue={f.label} placeholder="Label" aria-label="Label" />
                      <Input name="field_value" defaultValue={f.value} placeholder="Value" aria-label="Value" />
                    </div>
                  ))}
                  <label className="block text-sm">Notes
                    <Textarea name="body_md" defaultValue={s.body_md} rows={5} />
                  </label>
                </ActionForm>
              </details>
            ) : null}
          </Card>
        ))}
      </div>

      {access.is_owner && !archived ? (
        <Card title="Archive this property" className="mt-8" tone="cream">
          <p className="mb-2 text-sm text-muted">Archived properties are never deleted. They stay visible in history, read-only.</p>
          <form action={archiveProperty} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="property_id" value={property.id} />
            <Input name="confirm" placeholder="Type ARCHIVE" className="max-w-40" aria-label="Type ARCHIVE to confirm" />
            <Button variant="secondary" type="submit">Archive</Button>
          </form>
        </Card>
      ) : null}
    </AppShell>
  );
}
