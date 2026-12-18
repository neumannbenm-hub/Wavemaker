import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Card, Input, Notice, PageHeader, Select } from "@/components/ui";
import { requireOwner } from "@/lib/access";
import { canSendInvites } from "@/lib/server/auth-admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { addPerson } from "../actions";

const ROLES = [
  ["cleaner", "Cleaner (rentals)"],
  ["hotel_staff", "Hotel staff (room attendant, front desk)"],
  ["maintenance", "Maintenance"],
  ["contractor", "Contractor"],
  ["hk_lead", "Housekeeping lead"],
  ["gm", "General manager"],
] as const;

export default async function NewPersonPage() {
  const access = await requireOwner();
  const supabase = await createSupabaseServerClient();
  const [{ data: properties }, { data: groups }] = await Promise.all([
    supabase.from("properties").select("id, name").is("archived_at", null).order("name"),
    supabase.from("property_groups").select("id, name").is("archived_at", null).order("name"),
  ]);
  return (
    <AppShell access={access}>
      <PageHeader back={{ href: "/people", label: "People" }} title="Add person"
        description="They get an email with a sign-in link. They only see the properties you pick here." />
      {!canSendInvites() ? (
        <div className="mb-4" data-testid="invites-off">
          <Notice tone="warn">
            Sign-in invitations aren&apos;t switched on yet. You can still add people now; to email them, add the
            Supabase secret key to the web service in Railway as <code>SUPABASE_SECRET_KEY</code> (README, &quot;Adding people&quot;).
          </Notice>
        </div>
      ) : null}
      <Card>
        <ActionForm action={addPerson} submitLabel="Add and send invite" testId="add-person-form">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="block text-sm">Full name
              <Input name="full_name" required maxLength={200} autoComplete="off" />
            </label>
            <label className="block text-sm">Email
              <Input name="email" type="email" required maxLength={254} autoComplete="off" />
            </label>
            <label className="block text-sm">Mobile phone (optional, for text alerts)
              <Input name="phone" type="tel" maxLength={40} autoComplete="off" />
            </label>
            <label className="block text-sm">Role
              <Select name="role" defaultValue="cleaner" className="w-full">
                {ROLES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="block text-sm">Where they work
              <Select name="where" required defaultValue="" className="w-full">
                <option value="" disabled>Choose…</option>
                <optgroup label="One property">
                  {(properties ?? []).map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}
                </optgroup>
                {(groups ?? []).length > 0 ? (
                  <optgroup label="A group of properties">
                    {(groups ?? []).map((g) => <option key={g.id} value={`g:${g.id}`}>{g.name}</option>)}
                  </optgroup>
                ) : null}
                <option value="all">All properties</option>
              </Select>
            </label>
            <label className="block text-sm">Employee or contractor
              <Select name="employment_type" defaultValue="employee" className="w-full">
                <option value="employee">Employee</option>
                <option value="contractor">Contractor</option>
              </Select>
            </label>
            <label className="block text-sm">Language for their screens
              <Select name="language" defaultValue="en" className="w-full">
                <option value="en">English</option>
                <option value="es">Spanish</option>
              </Select>
            </label>
          </div>
          <p className="text-xs text-muted">
            Anyone you give &quot;All properties&quot; will be asked to set up two-step sign-in, like you.
            You can add more places, skills and the day clock on their page afterwards.
          </p>
        </ActionForm>
      </Card>
    </AppShell>
  );
}
