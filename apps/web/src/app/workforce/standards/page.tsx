import { ActionForm } from "@/components/action-form";
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { archiveRow, saveStandard } from "../actions";

const KINDS = ["turnover", "inspection", "maintenance", "winterization", "seasonal", "hk_room", "other"];
const kindLabel = (k: string) => (k === "hk_room" ? "hotel room clean" : k);

export default async function StandardsPage() {
  const access = await requireManager();
  const supabase = await createSupabaseServerClient();
  const [{ data: standards }, { data: properties }, { data: settings }] = await Promise.all([
    supabase.from("labor_standards").select("id, property_id, job_kind, room_type, clean_type, minutes, notes, properties(name)").is("archived_at", null).order("job_kind"),
    supabase.from("properties").select("id, name, business_unit, turnover_minutes").eq("status", "active").order("name"),
    supabase.from("settings").select("key, value, description").like("key", "workforce.%").order("key"),
  ]);
  return (
    <>
      <PageHeader title="Labor standards" eyebrow="Workforce"
        description="How long each kind of work takes. The forecast multiplies these by the bookings and jobs coming up." />
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <Card title="Hotel rooms and job types" padded={false}>
            {(standards ?? []).length ? (
              <table className="data border-t border-line" data-testid="standards">
                <thead><tr><th>Work</th><th>Where</th><th className="text-right">Minutes</th>{access.is_owner ? <th /> : null}</tr></thead>
                <tbody>
                  {(standards ?? []).map((s) => {
                    const p = Array.isArray(s.properties) ? s.properties[0] : s.properties;
                    return (
                      <tr key={s.id}>
                        <td className="capitalize">{kindLabel(s.job_kind)}{s.clean_type ? ` · ${s.clean_type}` : ""}{s.room_type ? <Badge className="ml-2">{s.room_type}</Badge> : null}</td>
                        <td>{p?.name ?? <span className="text-muted">Every property</span>}</td>
                        <td className="text-right font-semibold">{s.minutes}</td>
                        {access.is_owner ? (
                          <td className="text-right">
                            <form action={archiveRow}><input type="hidden" name="table" value="labor_standards" /><input type="hidden" name="id" value={s.id} />
                              <Button variant="ghost" size="sm" type="submit">Retire</Button></form>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : <div className="p-5"><EmptyState title="No standards yet" /></div>}
          </Card>
          <Card title="Rental turnovers" description="Each rental's turnover length is set on its property page (Turnover length).">
            <ul className="divide-y divide-line text-sm">
              {(properties ?? []).filter((p) => p.business_unit === "rental").map((p) => (
                <li key={p.id} className="flex justify-between py-2"><span>{p.name}</span><span className="font-semibold">{p.turnover_minutes ? `${p.turnover_minutes} min` : <span className="text-muted">default</span>}</span></li>
              ))}
            </ul>
          </Card>
        </div>
        <div className="space-y-5 lg:col-span-2">
          {access.is_owner ? (
            <Card title="Add a standard" tone="cream">
              <ActionForm action={saveStandard} submitLabel="Add standard" testId="standard-form">
                <Field label="Work"><Select name="job_kind" defaultValue="hk_room" className="w-full">{KINDS.map((k) => <option key={k} value={k}>{kindLabel(k)}</option>)}</Select></Field>
                <Field label="Hotel clean type" hint="Only for hotel room cleans."><Select name="clean_type" defaultValue="" className="w-full"><option value="">Any</option><option value="departure">Checkout (departure)</option><option value="stayover">Stayover</option></Select></Field>
                <Field label="Property"><Select name="property_id" defaultValue="" className="w-full"><option value="">Every property</option>{(properties ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
                <Field label="Room type" hint="e.g. King. Leave blank for every room type."><Input name="room_type" maxLength={80} /></Field>
                <Field label="Minutes"><Input name="minutes" type="number" min={1} max={1440} required /></Field>
                <Field label="Notes"><Input name="notes" maxLength={300} /></Field>
              </ActionForm>
            </Card>
          ) : null}
          <Card title="Workforce settings" description="Change these with the Owner. Shown here so everyone reads the forecast the same way.">
            <dl className="divide-y divide-line text-sm">
              {(settings ?? []).filter((s) => !s.key.endsWith("kind_skills")).map((s) => (
                <div key={s.key} className="py-2"><dt className="font-semibold">{String(s.value)}</dt><dd className="text-muted">{s.description}</dd></div>
              ))}
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
