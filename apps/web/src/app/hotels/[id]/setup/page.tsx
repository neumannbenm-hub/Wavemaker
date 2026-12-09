import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireManager } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { saveRoom, saveZone } from "../../actions";

export default async function HotelSetupPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireManager();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: hotel } = await supabase.from("properties").select("id, name, business_unit, pms_system").eq("id", id).maybeSingle();
  if (!hotel || hotel.business_unit !== "hotel") notFound();
  const [{ data: zones }, { data: rooms }] = await Promise.all([
    supabase.from("hotel_zones").select("id, name, kind, sort").eq("property_id", id).is("archived_at", null).order("sort"),
    supabase.from("units").select("id, name, room_type, zone_id, pms_unit_id, sort").eq("property_id", id).is("archived_at", null).order("sort").order("name"),
  ]);
  const zoneOptions = (zones ?? []).map((z) => <option key={z.id} value={z.id}>{z.name}</option>);
  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}`, label: "Room board" }} eyebrow={hotel.name} title="Rooms & floors"
        description="Set up this hotel's floors or zones and its rooms. Each hotel is set up on its own. Room IDs link a room to the booking system's room." />
      <div className="grid gap-5 lg:grid-cols-5">
        <Card title={`Rooms (${(rooms ?? []).length})`} className="lg:col-span-3" padded={false}>
          <div className="overflow-x-auto border-t border-line">
            <table className="data" data-testid="setup-rooms">
              <thead><tr><th>Room</th><th>Type</th><th>Floor / zone</th><th>{hotel.pms_system ?? "Booking system"} room ID</th><th /></tr></thead>
              <tbody>
                {(rooms ?? []).map((r) => (
                  <tr key={r.id}>
                    <td colSpan={5} className="!p-0">
                      <ActionForm action={saveRoom} submitLabel="Save" variant="secondary" className="flex flex-wrap items-center gap-2 !space-y-0 px-3 py-2">
                        <input type="hidden" name="id" value={r.id} /><input type="hidden" name="property_id" value={id} />
                        <Input name="name" defaultValue={r.name} aria-label="Room number" className="!min-h-9 w-20" />
                        <Input name="room_type" defaultValue={r.room_type ?? ""} aria-label="Room type" className="!min-h-9 w-36" />
                        <Select name="zone_id" defaultValue={r.zone_id ?? ""} aria-label="Floor or zone" className="!min-h-9"><option value="">None</option>{zoneOptions}</Select>
                        <Input name="pms_unit_id" defaultValue={r.pms_unit_id ?? ""} aria-label="Booking system room ID" className="!min-h-9 w-28" />
                        <input type="hidden" name="sort" value={r.sort} />
                      </ActionForm>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <div className="space-y-5 lg:col-span-2">
          <Card title="Add a room" tone="cream">
            <ActionForm action={saveRoom} submitLabel="Add room" testId="add-room-form">
              <input type="hidden" name="id" value="" /><input type="hidden" name="property_id" value={id} />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Room number"><Input name="name" required maxLength={20} /></Field>
                <Field label="Room type"><Input name="room_type" maxLength={60} placeholder="e.g. King" /></Field>
                <Field label="Floor / zone"><Select name="zone_id" defaultValue="" className="w-full"><option value="">None</option>{zoneOptions}</Select></Field>
                <Field label="Booking system room ID"><Input name="pms_unit_id" maxLength={100} /></Field>
                <Field label="Order on the board"><Input name="sort" type="number" min={0} defaultValue={100} /></Field>
              </div>
            </ActionForm>
          </Card>
          <Card title="Floors and zones">
            <ul className="mb-3 flex flex-wrap gap-2 text-sm" data-testid="setup-zones">{(zones ?? []).map((z) => <li key={z.id} className="rounded-full bg-subtle px-3 py-1">{z.name}</li>)}</ul>
            <ActionForm action={saveZone} submitLabel="Add" testId="add-zone-form">
              <input type="hidden" name="property_id" value={id} />
              <div className="grid grid-cols-3 gap-3">
                <Field label="Name" className="col-span-2"><Input name="name" required maxLength={60} placeholder="e.g. Floor 3 or Garden wing" /></Field>
                <Field label="Kind"><Select name="kind" defaultValue="floor" className="w-full"><option value="floor">Floor</option><option value="zone">Zone</option></Select></Field>
              </div>
              <input type="hidden" name="sort" value={((zones ?? []).length + 1) * 10} />
            </ActionForm>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
