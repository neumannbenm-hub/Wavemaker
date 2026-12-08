import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { CategoryBadge } from "@/components/category-badge";
import { DecisionCard } from "@/components/decision-card";
import { Badge, Button, Card, DataList, Field, Input, Notice, PageHeader, Select } from "@/components/ui";
import { isManager, requireAccess } from "@/lib/access";
import { loadCategories } from "@/lib/server/categories";
import { decisionsFor } from "@/lib/server/decision-views";
import { signedUrls } from "@/lib/server/uploads";
import { dateFromNow } from "@/lib/when";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PRIORITY_TONE, TICKET_STATUS_TONE } from "@/lib/ticket-ui";
import { addTicketPhoto, makeJobFromTicket, updateTicket } from "../actions";

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");

const PROBLEM_KIND: Record<string, string> = { broken: "Broken", damaged: "Damaged", missing: "Missing", other: "Other problem" };

export default async function TicketPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const access = await requireAccess();
  const { id } = await params;
  const { created } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: t } = await supabase.from("items")
    .select("*, properties(id, name, address), vendors(id, name, email, phone, contact_name), people:owner_person_id(full_name), creator:created_by(full_name)")
    .eq("id", id).eq("type", "ticket").maybeSingle();
  if (!t) notFound();
  const manager = isManager(access);
  const prop = Array.isArray(t.properties) ? t.properties[0] : t.properties;
  const vendor = Array.isArray(t.vendors) ? t.vendors[0] : t.vendors;
  const owner = Array.isArray(t.people) ? t.people[0] : t.people;
  const creator = Array.isArray(t.creator) ? t.creator[0] : t.creator;
  const [categories, { data: photos }, { data: people }, { data: vendors }, decisions] = await Promise.all([
    loadCategories(supabase),
    supabase.from("attachments").select("id, path").eq("entity_type", "item").eq("entity_id", t.id).is("archived_at", null).order("created_at"),
    manager ? supabase.from("people").select("id, full_name").eq("active", true).is("archived_at", null).eq("kind", "human").order("full_name") : Promise.resolve({ data: [] }),
    manager ? supabase.from("vendors").select("id, name").eq("active", true).is("archived_at", null).order("name") : Promise.resolve({ data: [] }),
    decisionsFor(supabase, access, "item", t.id),
  ]);
  const urls = await signedUrls(supabase, (photos ?? []).map((p) => p.path));
  const category = categories.find((c) => c.id === t.category_id);
  const open = !["done", "cancelled"].includes(t.status);
  // A vendor email is only ever a draft in the person's own email app (hard rule 2: nothing is sent by the app).
  const mailto = vendor?.email
    ? `mailto:${encodeURIComponent(vendor.email)}?subject=${encodeURIComponent(`Book N' Gather: ${t.title} at ${prop?.name ?? ""}`)}&body=${encodeURIComponent(
      `Hi ${vendor.contact_name ?? vendor.name},\n\nCould you take a look at this for us?\n\n${t.title}\n${t.body ? `${t.body}\n` : ""}\nProperty: ${prop?.name ?? ""}\n${prop?.address ? `Address: ${prop.address}\n` : ""}\nWe'll send access details separately once a time is set.\n\nThanks,\n${access.full_name}\nBook N' Gather`)}`
    : null;
  const tomorrow = dateFromNow(1);

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/tickets", label: "Tickets" }} eyebrow="Ticket" title={t.title} testId="ticket-title"
        description={<><Link className="link" href={`/properties/${prop?.id}`}>{prop?.name}</Link> · opened {fmt(t.created_at)}{creator ? ` by ${creator.full_name}` : ""}{t.source === "field_report" ? (t.source_job_id ? <> from <Link className="link" href={`/jobs/${t.source_job_id}`}>a job</Link></> : " from a job") : ""}</>}>
        <div className="flex flex-wrap gap-2">
          {t.problem_kind ? <Badge tone={t.problem_kind === "other" ? "info" : "warn"}>{PROBLEM_KIND[t.problem_kind] ?? t.problem_kind}</Badge> : null}
          {category ? <CategoryBadge name={category.name} color={category.color} /> : null}
          <Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge>
          <Badge tone={TICKET_STATUS_TONE[t.status]}>{t.status.replace("_", " ")}</Badge>
        </div>
        {created ? <div className="mt-3"><Notice>Ticket created.</Notice></div> : null}
        {manager && open && (t.problem_kind === "damaged" || t.problem_kind === "missing") ? (
          <p className="mt-3 text-sm text-muted">Guest damage or a missing item? <Link className="link" href={`/claims/new?property=${prop?.id}`}>Start a claim</Link> and add these photos as evidence.</p>
        ) : null}
      </PageHeader>

      {decisions.length ? <div className="mb-5 space-y-3">{decisions.map((d) => <DecisionCard key={d.id} d={d} />)}</div> : null}

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <Card title="Details">
            {t.body ? <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{t.body}</p> : <p className="text-sm text-muted">No details.</p>}
          </Card>
          <Card title={`Photos (${(photos ?? []).length})`}>
            <div className="mb-3 flex flex-wrap gap-2" data-testid="ticket-photos">
              {(photos ?? []).map((p) => urls.get(p.path) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <a key={p.id} href={urls.get(p.path)} target="_blank" rel="noopener noreferrer"><img src={urls.get(p.path)} alt="Ticket photo" className="h-24 w-24 rounded-brand object-cover ring-1 ring-line" /></a>
              ) : null)}
            </div>
            <ActionForm action={addTicketPhoto} submitLabel="Add photo" testId="ticket-photo-form">
              <input type="hidden" name="id" value={t.id} />
              <Input name="file" type="file" accept="image/*,application/pdf" required aria-label="Photo or PDF" className="py-1.5" />
            </ActionForm>
          </Card>
        </div>
        <div className="space-y-5 lg:col-span-2">
          <Card title="Who and when">
            <DataList items={[
              { label: "Assigned to", value: owner?.full_name ?? "—" },
              { label: "Vendor", value: vendor ? <Link className="link" href={`/vendors/${vendor.id}`}>{vendor.name}</Link> : "—" },
              { label: "Due", value: fmt(t.due_at) },
              { label: "Cost", value: t.cost !== null ? Number(t.cost).toLocaleString("en-US", { style: "currency", currency: "USD" }) : "—" },
              { label: "Job", value: t.job_id ? <Link className="link" href={`/jobs/${t.job_id}`}>Open job</Link> : "—" },
              ...(t.resolved_at ? [{ label: "Resolved", value: fmt(t.resolved_at) }] : []),
            ]} />
            {mailto && open ? (
              <div className="mt-4">
                <a href={mailto} className="inline-flex min-h-10 items-center rounded-brand border border-line bg-card px-4 text-sm font-semibold text-accent" data-testid="vendor-email">Draft email to {vendor?.name}</a>
                <p className="mt-1 text-xs text-muted">Opens a draft in your own email app. Nothing is sent until you press Send there.</p>
              </div>
            ) : null}
          </Card>
          {manager && open && !t.job_id ? (
            <Card title="Schedule it" description="Creates a job for this ticket (same property and category) so it shows on the schedule.">
              <form action={makeJobFromTicket} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={t.id} />
                <Field label="Day"><Input name="date" type="date" defaultValue={tomorrow} required /></Field>
                <Button type="submit">Make a job</Button>
              </form>
            </Card>
          ) : null}
          {manager ? (
            <Card title="Update" tone="cream">
              <ActionForm action={updateTicket} testId="ticket-update-form">
                <input type="hidden" name="id" value={t.id} />
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Status"><Select name="status" defaultValue={t.status} className="w-full">
                    <option value="open">Open</option><option value="in_progress">In progress</option><option value="waiting">Waiting</option><option value="done">Done</option><option value="cancelled">Cancelled</option></Select></Field>
                  <Field label="Priority"><Select name="priority" defaultValue={t.priority} className="w-full">
                    <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></Field>
                </div>
                <Field label="Category"><Select name="category_id" defaultValue={t.category_id ?? ""} className="w-full"><option value="">None</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
                <Field label="Assigned to"><Select name="owner_person_id" defaultValue={t.owner_person_id ?? ""} className="w-full"><option value="">Nobody</option>{(people ?? []).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</Select></Field>
                <Field label="Vendor"><Select name="vendor_id" defaultValue={t.vendor_id ?? ""} className="w-full"><option value="">None</option>{(vendors ?? []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Cost ($)"><Input name="cost" type="number" min={0} step="0.01" defaultValue={t.cost ?? ""} /></Field>
                  <Field label="Due"><Input name="due" type="date" defaultValue={t.due_at ? t.due_at.slice(0, 10) : ""} /></Field>
                </div>
              </ActionForm>
            </Card>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}
