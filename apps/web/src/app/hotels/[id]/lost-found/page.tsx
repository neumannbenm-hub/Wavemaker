import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, EmptyState, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { updateLostFound } from "../../staff-admin-actions";

const TONE = { logged: "warn", matched: "info", returned: "good", disposed: "neutral" } as const;

export default async function LostFoundPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: hotel } = await supabase.from("properties").select("id, name, business_unit").eq("id", id).maybeSingle();
  if (!hotel || hotel.business_unit !== "hotel") notFound();
  const { data: items } = await supabase.from("lost_found_items")
    .select("id, description, found_at, storage_spot, status, notes, unit_id, matched_reservation_id, units(name), people:found_by(full_name)")
    .eq("property_id", id).is("archived_at", null).order("found_at", { ascending: false }).limit(200);
  const unitIds = [...new Set((items ?? []).map((i) => i.unit_id).filter(Boolean) as string[])];
  const { data: stays } = unitIds.length ? await supabase.from("reservations").select("id, unit_id, check_in, check_out, guest_name")
    .in("unit_id", unitIds).is("archived_at", null).order("check_out", { ascending: false }).limit(500) : { data: [] };

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}`, label: "Room board" }} eyebrow={hotel.name} title="Lost & found"
        description="Logged by attendants from their phones. Match each item to the guest's stay, then record whether it was returned or disposed of." />
      {(items ?? []).length === 0 ? <EmptyState title="Nothing logged yet" /> : null}
      <div className="space-y-4" data-testid="lost-found">
        {(items ?? []).map((i) => {
          const u = Array.isArray(i.units) ? i.units[0] : i.units;
          const who = Array.isArray(i.people) ? i.people[0] : i.people;
          const found = new Date(i.found_at);
          // Likely guests: stays in that room around when it was found.
          const options = (stays ?? []).filter((s) => s.unit_id === i.unit_id && Date.parse(`${s.check_in}T00:00:00Z`) <= found.getTime() + 86400_000 && Date.parse(`${s.check_out}T23:59:59Z`) >= found.getTime() - 3 * 86400_000);
          return (
            <Card key={i.id} title={<span className="flex flex-wrap items-center gap-2">{i.description}<Badge tone={TONE[i.status as keyof typeof TONE]}>{i.status}</Badge></span>}
              description={`Room ${u?.name ?? "?"} · found ${found.toLocaleString()} by ${who?.full_name ?? "staff"}${i.storage_spot ? ` · kept at ${i.storage_spot}` : ""}`}>
              <ActionForm action={updateLostFound} submitLabel="Save" className="grid gap-3 md:grid-cols-2">
                <input type="hidden" name="id" value={i.id} /><input type="hidden" name="property_id" value={id} />
                <Field label="Guest's stay"><Select name="matched_reservation_id" defaultValue={i.matched_reservation_id ?? ""} className="w-full">
                  <option value="">Not matched yet</option>
                  {options.map((s) => <option key={s.id} value={s.id}>{s.check_in} → {s.check_out}{s.guest_name ? ` · ${s.guest_name}` : ""}</option>)}
                </Select></Field>
                <Field label="Status"><Select name="status" defaultValue={i.status} className="w-full">
                  <option value="logged">Logged</option><option value="matched">Matched to guest</option><option value="returned">Returned</option><option value="disposed">Disposed / donated</option>
                </Select></Field>
                <Field label="Kept at"><Input name="storage_spot" defaultValue={i.storage_spot ?? ""} maxLength={120} /></Field>
                <Field label="Notes"><Textarea name="notes" defaultValue={i.notes} rows={1} maxLength={2000} /></Field>
              </ActionForm>
            </Card>
          );
        })}
      </div>
    </AppShell>
  );
}
