import Link from "next/link";
import { localDate } from "@bg/core";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, EmptyState, Field, Input, PageHeader } from "@/components/ui";
import { requireOwner } from "@/lib/access";
import { getSettingValue } from "@/lib/server/workforce";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createPayPeriod } from "../actions";

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const STATUS_TONE = { open: "warn", approved: "info", exported: "good" } as const;

export default async function PayrollPage() {
  await requireOwner();
  const supabase = await createSupabaseServerClient();
  const [{ data: periods }, len, anchor] = await Promise.all([
    supabase.from("pay_periods").select("id, starts_on, ends_on, status, approved_at, exported_at").is("archived_at", null).order("starts_on", { ascending: false }),
    getSettingValue(supabase, "workforce.pay_period_days", 14),
    getSettingValue(supabase, "workforce.pay_period_anchor", "2026-11-30"),
  ]);
  // Suggest the period that contains today, following the anchor and length settings.
  const today = localDate(new Date(), "America/New_York");
  const n = Number(len) || 14;
  const offset = Math.floor((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${anchor}T12:00:00Z`)) / 86400_000 / n);
  const start = addDays(String(anchor), offset * n);

  return (
    <>
      <PageHeader title="Payroll" eyebrow="Workforce · Owner only"
        description="Approve each pay period's hours and pay, then export a spreadsheet for your payroll provider." />
      <div className="grid gap-5 lg:grid-cols-5">
        <Card title="Pay periods" className="lg:col-span-3" padded={false}>
          {(periods ?? []).length ? (
            <ul className="divide-y divide-line border-t border-line" data-testid="pay-periods">
              {(periods ?? []).map((p) => (
                <li key={p.id}>
                  <Link href={`/workforce/payroll/${p.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-subtle">
                    <span className="font-semibold">{fmt(p.starts_on)} – {fmt(p.ends_on)}</span>
                    <Badge tone={STATUS_TONE[p.status as keyof typeof STATUS_TONE] ?? "neutral"}>{p.status}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <div className="p-5"><EmptyState title="No pay periods yet">Create the current one on the right.</EmptyState></div>}
        </Card>
        <Card title="New pay period" tone="cream" className="lg:col-span-2" description={`Periods are ${n} days long (a setting).`}>
          <ActionForm action={createPayPeriod} submitLabel="Create pay period" testId="period-form">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Starts"><Input name="starts_on" type="date" defaultValue={start} required /></Field>
              <Field label="Ends"><Input name="ends_on" type="date" defaultValue={addDays(start, n - 1)} required /></Field>
            </div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
