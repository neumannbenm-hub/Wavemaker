import Link from "next/link";
import { jobPay, localDate } from "@bg/core";
import { CategoryBadge } from "@/components/category-badge";
import { Badge, Card, EmptyState, PageHeader, StatTile } from "@/components/ui";
import { requireOwner } from "@/lib/access";
import { loadCategories } from "@/lib/server/categories";
import { laborCostMonth } from "@/lib/server/workforce";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const hrs = (m: number) => (Math.round((m / 60) * 10) / 10).toLocaleString("en-US");
function shift(month: string, n: number) {
  const d = new Date(`${month}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}

export default async function LaborCostPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireOwner();
  const sp = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : localDate(new Date(), "America/New_York").slice(0, 7);
  const supabase = await createSupabaseServerClient();
  const [{ rows, forecast, jobs, rates }, { data: properties }, { data: people }, categories] = await Promise.all([
    laborCostMonth(supabase, month),
    supabase.from("properties").select("id, name").order("name"),
    supabase.from("people").select("id, full_name, employment_type"),
    loadCategories(supabase),
  ]);
  const byCategory = new Map<string, { minutes: number; amount: number; jobs: number }>();
  for (const j of jobs) {
    const pay = jobPay(j, rates);
    const k = j.categoryId ?? "none";
    const e = byCategory.get(k) ?? { minutes: 0, amount: 0, jobs: 0 };
    e.minutes += pay.minutes; e.amount += pay.amount ?? 0; e.jobs += 1;
    byCategory.set(k, e);
  }
  const name = new Map((properties ?? []).map((p) => [p.id, p.name]));
  const person = new Map((people ?? []).map((p) => [p.id, p]));
  const ids = [...new Set([...rows.map((r) => r.propertyId), ...forecast.keys()])].sort((a, b) => (name.get(a) ?? "").localeCompare(name.get(b) ?? ""));
  const total = rows.reduce((a, r) => ({ amount: a.amount + r.amount, minutes: a.minutes + r.minutes, jobs: a.jobs + r.jobs, unpriced: a.unpriced + r.unpriced }), { amount: 0, minutes: 0, jobs: 0, unpriced: 0 });
  const forecastTotal = [...forecast.values()].reduce((a, b) => a + b, 0);

  const byPerson = new Map<string, { minutes: number; amount: number; jobs: number }>();
  for (const j of jobs) {
    const k = j.personId ?? "none";
    const pay = jobPay(j, rates);
    const e = byPerson.get(k) ?? { minutes: 0, amount: 0, jobs: 0 };
    e.minutes += pay.minutes;
    e.amount += pay.amount ?? 0;
    e.jobs += 1;
    byPerson.set(k, e);
  }
  const monthLabel = new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <>
      <PageHeader title="Labor cost" eyebrow={`Workforce · ${monthLabel}`}
        description="Completed jobs × pay rates, per property. Forecast hours are every job planned that month."
        actions={<nav className="inline-flex rounded-brand border border-line bg-card p-0.5 text-sm font-semibold">
          <Link className="rounded-[7px] px-3 py-1.5 text-muted hover:text-fg" href={`?month=${shift(month, -1)}`}>← Previous</Link>
          <Link className="rounded-[7px] px-3 py-1.5 text-muted hover:text-fg" href={`?month=${shift(month, 1)}`}>Next →</Link>
        </nav>} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Labor cost" value={money(total.amount)} testId="labor-total" />
        <StatTile label="Hours worked" value={hrs(total.minutes)} hint={`${total.jobs} completed jobs`} />
        <StatTile label="Hours forecast" value={hrs(forecastTotal)} hint="all jobs planned this month" />
        <StatTile label="Jobs without a rate" value={total.unpriced} tone={total.unpriced ? "warn" : "good"} hint={total.unpriced ? "add a rate under Pay rates" : "all priced"} />
      </div>
      <Card title="By property" padded={false}>
        {ids.length ? (
          <div className="overflow-x-auto border-t border-line">
            <table className="data" data-testid="cost-by-property">
              <thead><tr><th>Property</th><th className="text-right">Jobs done</th><th className="text-right">Hours forecast</th><th className="text-right">Hours worked</th><th className="text-right">Labor cost</th></tr></thead>
              <tbody>
                {ids.map((id) => {
                  const r = rows.find((x) => x.propertyId === id);
                  return (
                    <tr key={id} data-testid={`cost-${name.get(id)}`}>
                      <td><Link className="link" href={`/properties/${id}`}>{name.get(id)}</Link></td>
                      <td className="text-right">{r?.jobs ?? 0}</td>
                      <td className="text-right">{hrs(forecast.get(id) ?? 0)}</td>
                      <td className="text-right">{hrs(r?.minutes ?? 0)}</td>
                      <td className="text-right font-semibold">{money(r?.amount ?? 0)}{r?.unpriced ? <Badge tone="warn" className="ml-2">{r.unpriced} unpriced</Badge> : null}</td>
                    </tr>
                  );
                })}
                <tr className="font-semibold">
                  <td>Total</td><td className="text-right">{total.jobs}</td><td className="text-right">{hrs(forecastTotal)}</td><td className="text-right">{hrs(total.minutes)}</td><td className="text-right">{money(total.amount)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : <div className="p-5"><EmptyState title="No jobs this month" /></div>}
      </Card>
      {byCategory.size ? (
        <Card title="By category" className="mt-6" padded={false}>
          <table className="data border-t border-line" data-testid="cost-by-category">
            <thead><tr><th>Category</th><th className="text-right">Jobs</th><th className="text-right">Hours</th><th className="text-right">Labor cost</th></tr></thead>
            <tbody>
              {[...byCategory.entries()].map(([id, e]) => {
                const c = categories.find((x) => x.id === id);
                return (
                  <tr key={id}>
                    <td>{c ? <CategoryBadge name={c.name} color={c.color} /> : <span className="text-muted">No category</span>}</td>
                    <td className="text-right">{e.jobs}</td><td className="text-right">{hrs(e.minutes)}</td><td className="text-right font-semibold">{money(Math.round(e.amount * 100) / 100)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      ) : null}
      {byPerson.size ? (
        <Card title="By person" className="mt-6" padded={false}>
          <table className="data border-t border-line">
            <thead><tr><th>Person</th><th className="text-right">Jobs</th><th className="text-right">Hours</th><th className="text-right">Pay</th></tr></thead>
            <tbody>
              {[...byPerson.entries()].map(([id, e]) => {
                const p = person.get(id);
                return (
                  <tr key={id}>
                    <td>{p?.full_name ?? <span className="text-muted">Nobody assigned</span>} {p?.employment_type ? <Badge tone={p.employment_type === "contractor" ? "violet" : "info"}>{p.employment_type}</Badge> : null}</td>
                    <td className="text-right">{e.jobs}</td><td className="text-right">{hrs(e.minutes)}</td><td className="text-right font-semibold">{money(Math.round(e.amount * 100) / 100)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      ) : null}
      <p className="mt-4 text-xs text-muted">Hours worked use check-in to check-out; if a job has no times, its estimate is used. A fixed amount set on a job overrides the rates.</p>
    </>
  );
}
