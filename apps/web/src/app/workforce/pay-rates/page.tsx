import { ActionForm } from "@/components/action-form";
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireOwner } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { archiveRow, savePayRate } from "../actions";

const KINDS = ["turnover", "inspection", "maintenance", "winterization", "seasonal", "hk_room", "other"];
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

export default async function PayRatesPage() {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  const [{ data: rates }, { data: people }, { data: properties }] = await Promise.all([
    supabase.from("pay_rates").select("id, person_id, property_id, job_kind, basis, amount, effective_from, effective_to, notes, people(full_name, employment_type), properties(name)")
      .is("archived_at", null).order("created_at"),
    supabase.from("people").select("id, full_name, employment_type").eq("active", true).is("archived_at", null).eq("kind", "human").order("full_name"),
    supabase.from("properties").select("id, name").eq("status", "active").order("name"),
  ]);
  const specificity = (r: { person_id: string | null; job_kind: string | null; property_id: string | null }) =>
    (r.person_id ? 4 : 0) + (r.job_kind ? 2 : 0) + (r.property_id ? 1 : 0);
  const sorted = [...(rates ?? [])].sort((a, b) => specificity(b) - specificity(a));

  return (
    <>
      <PageHeader title="Pay rates" eyebrow="Workforce · Owner only"
        description="Hourly or per job. When several rates fit a job, the most specific one wins: a person's own rate, then a job type, then a property." />
      <div className="grid gap-5 lg:grid-cols-5">
        <Card title="Current rates" className="lg:col-span-3" padded={false}>
          {sorted.length ? (
            <div className="overflow-x-auto border-t border-line">
              <table className="data" data-testid="pay-rates">
                <thead><tr><th>Who</th><th>Job type</th><th>Property</th><th className="text-right">Rate</th><th /></tr></thead>
                <tbody>
                  {sorted.map((r) => {
                    const p = Array.isArray(r.people) ? r.people[0] : r.people;
                    const pr = Array.isArray(r.properties) ? r.properties[0] : r.properties;
                    return (
                      <tr key={r.id}>
                        <td>{p ? <>{p.full_name} {p.employment_type ? <Badge tone={p.employment_type === "contractor" ? "violet" : "info"}>{p.employment_type}</Badge> : null}</> : <span className="text-muted">Anyone</span>}</td>
                        <td className="capitalize">{r.job_kind?.replace("hk_room", "hotel room") ?? <span className="text-muted normal-case">Any</span>}</td>
                        <td>{pr?.name ?? <span className="text-muted">Any</span>}</td>
                        <td className="text-right font-semibold">{money(Number(r.amount))}<span className="font-normal text-muted"> {r.basis === "hourly" ? "/ hour" : "/ job"}</span>
                          {r.effective_from || r.effective_to ? <span className="block text-xs font-normal text-muted">{r.effective_from ?? "…"} to {r.effective_to ?? "…"}</span> : null}</td>
                        <td className="text-right">
                          <form action={archiveRow}><input type="hidden" name="table" value="pay_rates" /><input type="hidden" name="id" value={r.id} />
                            <Button variant="ghost" size="sm" type="submit">Retire</Button></form>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <div className="p-5"><EmptyState title="No pay rates yet">Add a default rate per job type first, then person-specific ones.</EmptyState></div>}
        </Card>
        <Card title="Add a rate" tone="cream" className="lg:col-span-2">
          <ActionForm action={savePayRate} submitLabel="Add rate" testId="rate-form">
            <Field label="Person"><Select name="person_id" defaultValue="" className="w-full"><option value="">Anyone</option>{(people ?? []).map((p) => <option key={p.id} value={p.id}>{p.full_name}{p.employment_type ? ` (${p.employment_type})` : ""}</option>)}</Select></Field>
            <Field label="Job type"><Select name="job_kind" defaultValue="" className="w-full"><option value="">Any job type</option>{KINDS.map((k) => <option key={k} value={k}>{k.replace("hk_room", "hotel room clean")}</option>)}</Select></Field>
            <Field label="Property"><Select name="property_id" defaultValue="" className="w-full"><option value="">Any property</option>{(properties ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Paid"><Select name="basis" defaultValue="per_job" className="w-full"><option value="per_job">Per job</option><option value="hourly">Hourly</option></Select></Field>
              <Field label="Amount ($)"><Input name="amount" type="number" min={0} step="0.01" required /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From (optional)"><Input name="effective_from" type="date" /></Field>
              <Field label="Until (optional)"><Input name="effective_to" type="date" /></Field>
            </div>
            <Field label="Notes"><Input name="notes" maxLength={300} /></Field>
          </ActionForm>
          <p className="mt-3 text-xs text-muted">Rates are never deleted. Retiring one keeps it in the history and audit log.</p>
        </Card>
      </div>
    </>
  );
}
