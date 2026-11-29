import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Card, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { isManager, requireAccess } from "@/lib/access";
import { loadCategories } from "@/lib/server/categories";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createTicket } from "../actions";

export default async function NewTicketPage({ searchParams }: { searchParams: Promise<{ property?: string }> }) {
  const access = await requireAccess();
  const { property } = await searchParams;
  const supabase = await createSupabaseServerClient();
  const [{ data: properties }, categories, { data: vendors }] = await Promise.all([
    supabase.from("properties").select("id, name").eq("status", "active").order("name"),
    loadCategories(supabase),
    isManager(access) ? supabase.from("vendors").select("id, name").eq("active", true).is("archived_at", null).order("name") : Promise.resolve({ data: [] }),
  ]);
  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/tickets", label: "Tickets" }} title="New ticket" />
      <Card className="max-w-2xl">
        <ActionForm action={createTicket} submitLabel="Create ticket" testId="new-ticket-form">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Property"><Select name="property_id" defaultValue={property ?? ""} required className="w-full"><option value="" disabled>Choose…</option>{(properties ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="Category"><Select name="category_id" defaultValue={categories.find((c) => c.slug === "maintenance")?.id ?? ""} className="w-full">{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          </div>
          <Field label="What needs doing?"><Input name="title" required maxLength={300} placeholder="e.g. Kitchen faucet drips" /></Field>
          <Field label="Details" hint="Never put door or lock codes here; they live in the property's encrypted codes."><Textarea name="body" rows={4} maxLength={5000} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Priority"><Select name="priority" defaultValue="normal" className="w-full"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></Field>
            <Field label="Due (optional)"><Input name="due" type="date" /></Field>
            {(vendors ?? []).length ? <Field label="Vendor (optional)"><Select name="vendor_id" defaultValue="" className="w-full"><option value="">None</option>{(vendors ?? []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field> : null}
          </div>
        </ActionForm>
      </Card>
    </AppShell>
  );
}
