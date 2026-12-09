import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Card, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { dateFromNow } from "@/lib/when";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createClaim } from "../actions";

export default async function NewClaimPage({ searchParams }: { searchParams: Promise<{ property?: string }> }) {
  const access = await requireManager();
  const { property } = await searchParams;
  const supabase = await createSupabaseServerClient();
  const since = dateFromNow(-45);
  const [{ data: properties }, { data: stays }] = await Promise.all([
    supabase.from("properties").select("id, name").eq("status", "active").order("name"),
    supabase.from("reservations").select("id, property_id, check_in, check_out, guest_name, properties(name)")
      .gte("check_out", since).lte("check_out", dateFromNow(0)).neq("status", "cancelled").order("check_out", { ascending: false }).limit(60),
  ]);
  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/claims", label: "Claims" }} title="New damage claim"
        description="Start with what happened. You'll add photos and other evidence on the next page, then send it for approval." />
      <Card className="max-w-2xl">
        <ActionForm action={createClaim} submitLabel="Create claim" testId="new-claim-form">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Property"><Select name="property_id" defaultValue={property ?? ""} required className="w-full"><option value="" disabled>Choose…</option>{(properties ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="File with"><Select name="platform" defaultValue="airbnb" className="w-full"><option value="airbnb">Airbnb (Resolution Center)</option><option value="waivo">Waivo</option><option value="vrbo">Vrbo</option><option value="other">Other</option></Select></Field>
          </div>
          <Field label="Stay (optional)" hint="Links the guest's stay and sets the filing deadline from the checkout date.">
            <Select name="reservation_id" defaultValue="" className="w-full"><option value="">Not linked</option>
              {(stays ?? []).map((r) => { const p = Array.isArray(r.properties) ? r.properties[0] : r.properties; return <option key={r.id} value={r.id}>{p?.name} · {r.check_in} → {r.check_out}{r.guest_name ? ` · ${r.guest_name}` : ""}</option>; })}
            </Select>
          </Field>
          <Field label="What was damaged?"><Input name="title" required maxLength={200} placeholder="e.g. Stained sofa cushion" /></Field>
          <Field label="What happened"><Textarea name="description" rows={4} maxLength={5000} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Amount ($)"><Input name="amount" type="number" min={0} step="0.01" /></Field>
            <Field label="Found on"><Input name="incident_date" type="date" /></Field>
            <Field label="Guest checked out" hint="If no stay is linked."><Input name="checkout_date" type="date" /></Field>
          </div>
        </ActionForm>
      </Card>
    </AppShell>
  );
}
