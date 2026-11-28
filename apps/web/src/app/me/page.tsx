import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { AvailabilityForm } from "@/components/availability-form";
import { Badge, Card, Input, PageHeader } from "@/components/ui";
import { requireAccess } from "@/lib/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requestTimeOff } from "../people/actions";
import { NotificationSettings } from "./notification-settings";

export default async function MePage() {
  const access = await requireAccess();
  const supabase = await createSupabaseServerClient();
  const [{ data: rules }, { data: off }] = await Promise.all([
    supabase.from("availability_rules").select("weekday, start_time, end_time").eq("person_id", access.person_id).is("archived_at", null),
    supabase.from("time_off").select("id, starts_at, ends_at, status").eq("person_id", access.person_id).is("archived_at", null).order("starts_at", { ascending: false }).limit(10),
  ]);
  return (
    <AppShell access={access}>
      <PageHeader eyebrow={access.full_name} title="My schedule and alerts" />
      <div className="grid gap-5 md:grid-cols-2">
        <Card title="When I can work"><AvailabilityForm personId={access.person_id} rules={rules ?? []} /></Card>
        <Card title="Ask for time off">
          <ActionForm action={requestTimeOff} submitLabel="Send request" testId="time-off-form">
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-sm">From<Input type="date" name="start" required /></label>
              <label className="block text-sm">To<Input type="date" name="end" required /></label>
            </div>
            <label className="block text-sm">Reason (optional)<Input name="reason" maxLength={300} /></label>
          </ActionForm>
          <ul className="mt-3 space-y-1 text-sm">
            {(off ?? []).map((t) => <li key={t.id}>{new Date(t.starts_at).toLocaleDateString()} → {new Date(new Date(t.ends_at).getTime() - 1).toLocaleDateString()} <Badge>{t.status}</Badge></li>)}
          </ul>
        </Card>
        <NotificationSettings />
      </div>
    </AppShell>
  );
}
