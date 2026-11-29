import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { DecisionCard } from "@/components/decision-card";
import { Badge, Card, DataList, Field, Input, Notice, PageHeader, Select, Textarea } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { CLAIM_TONE, deadlineBadge, money } from "@/lib/claim-ui";
import { decisionsFor } from "@/lib/server/decision-views";
import { signedUrls } from "@/lib/server/uploads";
import { isoFromNow } from "@/lib/when";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { addClaimEvidence, recordClaimOutcome, sendForApproval, updateClaim } from "../actions";

export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: c } = await supabase.from("claims")
    .select("*, properties(id, name), reservations(check_in, check_out, guest_name, guest_count), approver:approved_by(full_name), filer:filed_by(full_name)")
    .eq("id", id).maybeSingle();
  if (!c) notFound();
  const prop = Array.isArray(c.properties) ? c.properties[0] : c.properties;
  const stay = Array.isArray(c.reservations) ? c.reservations[0] : c.reservations;
  const approver = Array.isArray(c.approver) ? c.approver[0] : c.approver;
  const filer = Array.isArray(c.filer) ? c.filer[0] : c.filer;
  const editable = ["draft", "ready"].includes(c.status);
  const since = isoFromNow(-30);
  const [{ data: evidence }, { data: recent }, decisions] = await Promise.all([
    supabase.from("claim_evidence").select("id, kind, note, created_at, attachments(id, path, content_type)").eq("claim_id", id).is("archived_at", null).order("created_at"),
    editable ? supabase.from("attachments").select("id, path, created_at").eq("property_id", c.property_id).in("entity_type", ["checklist_run_item", "item", "job"])
      .like("content_type", "image/%").gte("created_at", since).is("archived_at", null).order("created_at", { ascending: false }).limit(24) : Promise.resolve({ data: [] }),
    decisionsFor(supabase, access, "claim", id),
  ]);
  const evAtt = (evidence ?? []).map((e) => (Array.isArray(e.attachments) ? e.attachments[0] : e.attachments)).filter(Boolean) as { id: string; path: string; content_type: string }[];
  const used = new Set(evAtt.map((a) => a.id));
  const urls = await signedUrls(supabase, [...evAtt.map((a) => a.path), ...(recent ?? []).map((r) => r.path)]);

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/claims", label: "Claims" }} eyebrow={<span className="capitalize">{c.platform} claim</span>} title={c.title} testId="claim-title"
        description={<><Link className="link" href={`/properties/${prop?.id}`}>{prop?.name}</Link> · {money(Number(c.amount))}</>}>
        <div className="flex flex-wrap gap-2" data-testid="claim-status">
          <Badge tone={CLAIM_TONE[c.status]}>{c.status}</Badge>
          {editable || c.status === "approved" ? deadlineBadge(c.deadline_on) : null}
        </div>
      </PageHeader>

      {decisions.length ? <div className="mb-5 space-y-3">{decisions.map((d) => <DecisionCard key={d.id} d={d} />)}</div> : null}
      {c.status === "approved" ? (
        <div className="mb-5"><Notice tone="info">Approved by {approver?.full_name ?? "a manager"} on {new Date(c.approved_at!).toLocaleString()}. File it on {c.platform === "waivo" ? "Waivo" : c.platform === "airbnb" ? "Airbnb's Resolution Center" : "the platform"}, then record it below.</Notice></div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <Card title="What happened">
            {c.description ? <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{c.description}</p> : <p className="text-sm text-muted">No description yet.</p>}
          </Card>
          <Card title={`Evidence (${(evidence ?? []).length})`}>
            <div className="mb-3 flex flex-wrap gap-2" data-testid="claim-evidence">
              {(evidence ?? []).map((e) => {
                const a = Array.isArray(e.attachments) ? e.attachments[0] : e.attachments;
                if (a && urls.get(a.path) && a.content_type.startsWith("image/")) {
                  // eslint-disable-next-line @next/next/no-img-element
                  return <a key={e.id} href={urls.get(a.path)} target="_blank" rel="noopener noreferrer"><img src={urls.get(a.path)} alt="Evidence" className="h-24 w-24 rounded-brand object-cover ring-1 ring-line" /></a>;
                }
                if (a && urls.get(a.path)) return <a key={e.id} className="link text-sm" href={urls.get(a.path)} target="_blank" rel="noopener noreferrer">PDF</a>;
                return <p key={e.id} className="w-full rounded-brand bg-subtle p-2 text-sm">{e.note}</p>;
              })}
              {(evidence ?? []).length === 0 ? <p className="text-sm text-muted">No evidence yet.</p> : null}
            </div>
            {editable ? (
              <ActionForm action={addClaimEvidence} submitLabel="Add evidence" testId="evidence-form">
                <input type="hidden" name="id" value={c.id} />
                {(recent ?? []).filter((r) => !used.has(r.id)).length ? (
                  <fieldset>
                    <legend className="mb-1 text-sm font-semibold">Photos from this property (last 30 days)</legend>
                    <div className="flex flex-wrap gap-2">
                      {(recent ?? []).filter((r) => !used.has(r.id)).map((r) => urls.get(r.path) ? (
                        <label key={r.id} className="relative cursor-pointer">
                          <input type="checkbox" name="attachment_ids" value={r.id} className="absolute left-1 top-1 size-5" aria-label="Use this photo" />
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={urls.get(r.path)} alt="Property photo" className="h-20 w-20 rounded-brand object-cover ring-1 ring-line" />
                        </label>
                      ) : null)}
                    </div>
                  </fieldset>
                ) : null}
                <Field label="Or upload a photo, receipt or PDF"><Input name="file" type="file" accept="image/*,application/pdf" className="py-1.5" /></Field>
                <Field label="Note (optional)"><Input name="note" maxLength={2000} placeholder="e.g. Replacement quote from upholsterer" /></Field>
              </ActionForm>
            ) : null}
          </Card>
        </div>
        <div className="space-y-5 lg:col-span-2">
          <Card title="Claim">
            <DataList items={[
              { label: "Amount", value: money(Number(c.amount)) },
              { label: "Platform", value: <span className="capitalize">{c.platform}</span> },
              { label: "Found on", value: c.incident_date ?? "—" },
              { label: "Guest checked out", value: c.checkout_date ?? "—" },
              { label: "File by", value: c.deadline_on ?? "—" },
              ...(stay ? [{ label: "Stay", value: `${stay.check_in} → ${stay.check_out}${stay.guest_name ? ` · ${stay.guest_name}` : ""}` }] : []),
              ...(c.filed_at ? [{ label: "Filed", value: `${new Date(c.filed_at).toLocaleDateString()}${filer ? ` by ${filer.full_name}` : ""}${c.external_ref ? ` · ref ${c.external_ref}` : ""}` }] : []),
              ...(c.outcome_amount !== null ? [{ label: "Recovered", value: money(Number(c.outcome_amount)) }] : []),
            ]} />
          </Card>
          {editable ? (
            <Card title="Send for approval" tone="cream" description="Filing needs a recorded approval from the Owner (or the property's GM). The approval appears on this page.">
              <ActionForm action={sendForApproval} submitLabel={c.status === "ready" ? "Sent: waiting for approval" : "Send for approval"} testId="send-approval-form">
                <input type="hidden" name="id" value={c.id} />
              </ActionForm>
            </Card>
          ) : null}
          {["approved", "filed", "paid", "denied"].includes(c.status) ? (
            <Card title="Record what happened" testId="outcome-card">
              <ActionForm action={recordClaimOutcome} submitLabel="Record" testId="outcome-form">
                <input type="hidden" name="id" value={c.id} />
                <Field label="Status"><Select name="status" defaultValue={c.status === "approved" ? "filed" : c.status === "filed" ? "paid" : "closed"} className="w-full">
                  {c.status === "approved" ? <option value="filed">Filed with the platform</option> : null}
                  {c.status === "filed" ? <><option value="paid">Paid</option><option value="denied">Denied</option></> : null}
                  {["paid", "denied"].includes(c.status) ? <option value="closed">Closed</option> : null}
                </Select></Field>
                {c.status === "approved" ? <Field label="Platform reference (optional)"><Input name="external_ref" maxLength={120} /></Field> : <input type="hidden" name="external_ref" value="" />}
                {c.status === "filed" ? <Field label="Amount recovered ($)"><Input name="outcome_amount" type="number" min={0} step="0.01" /></Field> : <input type="hidden" name="outcome_amount" value="" />}
              </ActionForm>
            </Card>
          ) : null}
          {editable ? (
            <Card title="Edit">
              <ActionForm action={updateClaim}>
                <input type="hidden" name="id" value={c.id} />
                <Field label="Title"><Input name="title" defaultValue={c.title} required maxLength={200} /></Field>
                <Field label="What happened"><Textarea name="description" defaultValue={c.description} rows={3} /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Amount ($)"><Input name="amount" type="number" min={0} step="0.01" defaultValue={Number(c.amount)} /></Field>
                  <Field label="File with"><Select name="platform" defaultValue={c.platform} className="w-full"><option value="airbnb">Airbnb</option><option value="waivo">Waivo</option><option value="vrbo">Vrbo</option><option value="other">Other</option></Select></Field>
                  <Field label="Found on"><Input name="incident_date" type="date" defaultValue={c.incident_date ?? ""} /></Field>
                  <Field label="Checked out"><Input name="checkout_date" type="date" defaultValue={c.checkout_date ?? ""} /></Field>
                </div>
              </ActionForm>
            </Card>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}
