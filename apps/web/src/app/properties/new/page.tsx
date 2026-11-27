import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Card, Input, Select } from "@/components/ui";
import { requireOwner } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createProperty } from "../actions";

const TIMEZONES = ["America/Detroit", "America/New_York", "America/Chicago", "America/Indiana/Indianapolis"];

export default async function NewPropertyPage({ searchParams }: { searchParams: Promise<{ pms?: string; ext?: string; name?: string }> }) {
  const prefill = await searchParams;
  const pms = ["ownerrez", "cloudbeds", "mews"].includes(prefill.pms ?? "") ? prefill.pms! : "";
  const access = await requireOwner();
  const supabase = await createSupabaseServerClient();
  const { data: groups } = await supabase.from("property_groups").select("id, name, business_unit").is("archived_at", null).order("name");

  return (
    <AppShell access={access}>
      <h1 className="mb-1 text-2xl font-semibold">Add property</h1>
      <p className="mb-4 text-sm text-[var(--muted)]">
        Start with the basics. The information page is created with the standard sections, ready to fill in. Access codes are added on the property page.
      </p>
      <Card>
        <ActionForm action={createProperty} submitLabel="Create property" testId="new-property-form">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="block text-sm">Name
              <Input name="name" required maxLength={200} placeholder="e.g. Sample Pinecone Cabin" defaultValue={prefill.name?.slice(0, 200) ?? ""} />
            </label>
            <label className="block text-sm">Type
              <Select name="business_unit" defaultValue="rental" className="w-full">
                <option value="rental">Short-term rental</option>
                <option value="hotel">Hotel</option>
              </Select>
            </label>
            <label className="block text-sm">Group (optional)
              <Select name="group_id" defaultValue="" className="w-full">
                <option value="">No group</option>
                {(groups ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </Select>
            </label>
            <label className="block text-sm">…or new group name
              <Input name="new_group" maxLength={120} placeholder="e.g. Ship Street" />
            </label>
            <label className="block text-sm md:col-span-2">Address
              <Input name="address" maxLength={300} />
            </label>
            <label className="block text-sm">Time zone
              <Select name="timezone" defaultValue="America/Detroit" className="w-full">
                {TIMEZONES.map((t) => <option key={t} value={t}>{t}</option>)}
              </Select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">Check-in
                <Input name="default_checkin_time" type="time" defaultValue="16:00" />
              </label>
              <label className="block text-sm">Check-out
                <Input name="default_checkout_time" type="time" defaultValue="11:00" />
              </label>
            </div>
            <label className="block text-sm">Booking system (optional)
              <Select name="pms_system" defaultValue={pms} className="w-full">
                <option value="">Not linked yet</option>
                <option value="ownerrez">OwnerRez</option>
                <option value="cloudbeds">Cloudbeds</option>
                <option value="mews">Mews</option>
              </Select>
            </label>
            <label className="block text-sm">Listing / property ID in that system
              <Input name="pms_property_id" maxLength={100} defaultValue={prefill.ext?.slice(0, 100) ?? ""} />
            </label>
          </div>
        </ActionForm>
      </Card>
    </AppShell>
  );
}
