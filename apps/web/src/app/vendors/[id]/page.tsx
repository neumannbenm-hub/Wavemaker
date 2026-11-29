import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Badge, Button, Card, DataList, EmptyState, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { dateFromNow } from "@/lib/when";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PRIORITY_TONE, TICKET_STATUS_TONE } from "@/lib/ticket-ui";
import { addVendorDocument, retireVendorDocument, saveVendor } from "../actions";

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

export default async function VendorPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: v } = await supabase.from("vendors").select("*").eq("id", id).maybeSingle();
  if (!v) notFound();
  const [{ data: docs }, { data: tickets }] = await Promise.all([
    supabase.from("vendor_documents").select("id, kind, title, expires_on, file_path").eq("vendor_id", id).is("archived_at", null).order("expires_on", { nullsFirst: false }),
    supabase.from("items").select("id, type, title, status, priority, cost, created_at, properties(name)").eq("vendor_id", id).in("type", ["ticket", "work_order"]).is("archived_at", null).order("created_at", { ascending: false }).limit(100),
  ]);
  const paths = (docs ?? []).map((d) => d.file_path).filter(Boolean) as string[];
  const { data: signed } = paths.length ? await supabase.storage.from("attachments").createSignedUrls(paths, 600) : { data: [] };
  const url = new Map((signed ?? []).filter((s) => s.path && s.signedUrl).map((s) => [s.path!, s.signedUrl!]));
  const today = dateFromNow(0);
  const soon = dateFromNow(30);
  const spent = (tickets ?? []).reduce((a, t) => a + Number(t.cost ?? 0), 0);

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/vendors", label: "Vendors" }} eyebrow="Vendor" title={v.name} testId="vendor-name"
        description={(v.services ?? []).join(", ") || undefined}>
        <div className="flex flex-wrap gap-2">{v.preferred ? <Badge tone="brand">preferred</Badge> : null}{v.active ? null : <Badge>inactive</Badge>}</div>
      </PageHeader>
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <Card title="Documents" description="Insurance, W-9, licenses and contracts. You get a reminder before one expires." padded={false}>
            {(docs ?? []).length ? (
              <ul className="divide-y divide-line border-t border-line" data-testid="vendor-docs">
                {(docs ?? []).map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                    <span>
                      <span className="font-semibold">{d.file_path && url.get(d.file_path) ? <a className="link" href={url.get(d.file_path)} target="_blank" rel="noopener noreferrer">{d.title}</a> : d.title}</span>
                      <span className="ml-2 text-sm uppercase text-muted">{d.kind}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      {d.expires_on ? <Badge tone={d.expires_on < today ? "bad" : d.expires_on <= soon ? "warn" : "neutral"}>{d.expires_on < today ? "expired" : "expires"} {d.expires_on}</Badge> : <Badge>no expiry</Badge>}
                      <form action={retireVendorDocument}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="vendor_id" value={v.id} /><Button size="sm" variant="ghost" type="submit">Retire</Button></form>
                    </span>
                  </li>
                ))}
              </ul>
            ) : <div className="p-5"><EmptyState title="No documents yet" /></div>}
            <div className="border-t border-line p-5">
              <ActionForm action={addVendorDocument} submitLabel="Add document" testId="vendor-doc-form">
                <input type="hidden" name="vendor_id" value={v.id} />
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Type"><Select name="kind" defaultValue="insurance" className="w-full"><option value="insurance">Insurance</option><option value="w9">W-9</option><option value="license">License</option><option value="contract">Contract</option><option value="other">Other</option></Select></Field>
                  <Field label="Title" className="sm:col-span-2"><Input name="title" required maxLength={200} placeholder="e.g. Liability certificate 2027" /></Field>
                  <Field label="Expires"><Input name="expires_on" type="date" /></Field>
                  <Field label="File (PDF or photo, optional)" className="sm:col-span-2"><Input name="file" type="file" accept="application/pdf,image/*" className="py-1.5" /></Field>
                </div>
              </ActionForm>
            </div>
          </Card>
          <Card title="Work history" description={`${(tickets ?? []).length} tickets and work orders · ${money(spent)} recorded cost`} padded={false}>
            {(tickets ?? []).length ? (
              <ul className="divide-y divide-line border-t border-line" data-testid="vendor-tickets">
                {(tickets ?? []).map((t) => {
                  const p = Array.isArray(t.properties) ? t.properties[0] : t.properties;
                  return (
                    <li key={t.id}>
                      <Link href={t.type === "work_order" ? `/maintenance/${t.id}` : `/tickets/${t.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-subtle">
                        <span><span className="font-semibold">{t.title}</span><span className="block text-sm text-muted">{p?.name} · {new Date(t.created_at).toLocaleDateString()}</span></span>
                        <span className="flex gap-1.5">{t.cost !== null ? <Badge>{money(Number(t.cost))}</Badge> : null}<Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge><Badge tone={TICKET_STATUS_TONE[t.status]}>{t.status.replace("_", " ")}</Badge></span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : <div className="p-5"><EmptyState title="No tickets yet" /></div>}
          </Card>
        </div>
        <div className="space-y-5 lg:col-span-2">
          <Card title="Contact">
            <DataList items={[
              { label: "Contact", value: v.contact_name ?? "—" },
              { label: "Phone", value: v.phone ? <a className="link" href={`tel:${v.phone}`}>{v.phone}</a> : "—" },
              { label: "Email", value: v.email ?? "—" },
              { label: "Website", value: v.website ? <a className="link" href={v.website} target="_blank" rel="noopener noreferrer">Open</a> : "—" },
              { label: "Service area", value: v.service_area ?? "—" },
            ]} />
            {v.notes ? <p className="mt-3 whitespace-pre-wrap text-sm">{v.notes}</p> : null}
          </Card>
          <Card title="Edit" tone="cream">
            <ActionForm action={saveVendor}>
              <input type="hidden" name="id" value={v.id} />
              <Field label="Business name"><Input name="name" defaultValue={v.name} required maxLength={200} /></Field>
              <Field label="Services"><Input name="services" defaultValue={(v.services ?? []).join(", ")} maxLength={300} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Contact"><Input name="contact_name" defaultValue={v.contact_name ?? ""} maxLength={120} /></Field>
                <Field label="Phone"><Input name="phone" defaultValue={v.phone ?? ""} maxLength={40} /></Field>
              </div>
              <Field label="Email"><Input name="email" type="email" defaultValue={v.email ?? ""} /></Field>
              <Field label="Website"><Input name="website" type="url" defaultValue={v.website ?? ""} /></Field>
              <Field label="Service area"><Input name="service_area" defaultValue={v.service_area ?? ""} maxLength={200} /></Field>
              <Field label="Notes"><Textarea name="notes" defaultValue={v.notes} rows={2} maxLength={3000} /></Field>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="preferred" defaultChecked={v.preferred} /> Preferred vendor</label>
            </ActionForm>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
