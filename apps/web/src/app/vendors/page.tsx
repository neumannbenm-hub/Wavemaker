import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, EmptyState, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { dateFromNow } from "@/lib/when";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { saveVendor } from "./actions";

export default async function VendorsPage() {
  const access = await requireManager();
  const supabase = await createSupabaseServerClient();
  const soon = dateFromNow(30);
  const [{ data: vendors }, { data: expiring }] = await Promise.all([
    supabase.from("vendors").select("id, name, services, contact_name, phone, email, preferred, active").is("archived_at", null).order("preferred", { ascending: false }).order("name"),
    supabase.from("vendor_documents").select("vendor_id, expires_on").is("archived_at", null).not("expires_on", "is", null).lte("expires_on", soon),
  ]);
  const flag = new Map((expiring ?? []).map((d) => [d.vendor_id, d.expires_on!]));
  return (
    <AppShell access={access}>
      <PageHeader title="Vendors" description="Plumbers, electricians, landscapers and other outside help. Emails to vendors are drafts you send yourself." />
      <div className="grid gap-5 lg:grid-cols-5">
        <Card padded={false} className="lg:col-span-3">
          {(vendors ?? []).length ? (
            <ul className="divide-y divide-line" data-testid="vendors">
              {(vendors ?? []).map((v) => (
                <li key={v.id}>
                  <Link href={`/vendors/${v.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 hover:bg-subtle">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{v.name}</span>
                      <span className="block text-sm text-muted">{[v.contact_name, v.phone, v.email].filter(Boolean).join(" · ") || "No contact details"}</span>
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      {v.preferred ? <Badge tone="brand">preferred</Badge> : null}
                      {(v.services ?? []).slice(0, 3).map((s) => <Badge key={s}>{s}</Badge>)}
                      {flag.has(v.id) ? <Badge tone={flag.get(v.id)! < dateFromNow(0) ? "bad" : "warn"}>document expiring</Badge> : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <div className="p-5"><EmptyState title="No vendors yet" /></div>}
        </Card>
        <Card title="Add a vendor" tone="cream" className="lg:col-span-2">
          <ActionForm action={saveVendor} submitLabel="Add vendor" testId="vendor-form">
            <input type="hidden" name="id" value="" />
            <Field label="Business name"><Input name="name" required maxLength={200} /></Field>
            <Field label="Services" hint="Comma separated, e.g. plumbing, water heaters"><Input name="services" maxLength={300} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Contact"><Input name="contact_name" maxLength={120} /></Field>
              <Field label="Phone"><Input name="phone" maxLength={40} inputMode="tel" /></Field>
            </div>
            <Field label="Email"><Input name="email" type="email" /></Field>
            <Field label="Website"><Input name="website" type="url" placeholder="https://" /></Field>
            <Field label="Service area"><Input name="service_area" maxLength={200} /></Field>
            <Field label="Notes"><Textarea name="notes" rows={2} maxLength={3000} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="preferred" /> Preferred vendor</label>
          </ActionForm>
        </Card>
      </div>
    </AppShell>
  );
}
