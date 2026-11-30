import Link from "next/link";
import { notFound } from "next/navigation";
import { requestStats } from "@bg/core";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select, StatTile, Textarea } from "@/components/ui";
import { isManager, requireAccess } from "@/lib/access";
import { requestTypes, typeName } from "@/lib/server/guest-requests";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fromNow, isoFromNow } from "@/lib/when";
import { copyRequestTypes, logGuestRequest, saveRequestType, setGuestRequestStatus } from "../../requests-actions";

const ROUTE: Record<string, string> = { housekeeping: "Housekeeping", maintenance: "Maintenance", front_desk: "Front desk" };
const SOURCE: Record<string, string> = { front_desk: "At the front desk", phone: "By phone", in_person: "In person", staff: "Staff noticed", message: "By message" };
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const room = (n: string | undefined) => (n && /^\d/.test(n) ? `Room ${n}` : n ?? "");

export default async function GuestRequestsPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAccess();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: hotel } = await supabase.from("properties").select("id, name, business_unit, timezone").eq("id", id).maybeSingle();
  if (!hotel || hotel.business_unit !== "hotel") notFound();
  const manager = isManager(access);
  const now = fromNow(0);
  const [{ types, own }, allTypes, { data: rooms }, { data: open }, { data: recent }] = await Promise.all([
    requestTypes(supabase, id),
    manager ? requestTypes(supabase, id, true) : Promise.resolve({ types: [], own: false }),
    supabase.from("units").select("id, name, sort").eq("property_id", id).is("archived_at", null).order("sort"),
    supabase.from("guest_requests").select("id, status, details, source, priority, due_at, created_at, routes_to, assignee_person_id, work_order_id, units(name), guest_request_types(name, name_i18n), people:assignee_person_id(full_name)")
      .eq("property_id", id).in("status", ["open", "in_progress"]).is("archived_at", null).order("due_at"),
    supabase.from("guest_requests").select("id, status, routes_to, due_at, created_at, done_at, units(name), guest_request_types(name, name_i18n), people:done_by(full_name)")
      .eq("property_id", id).in("status", ["done", "cancelled"]).is("archived_at", null).gte("created_at", isoFromNow(-1)).order("done_at", { ascending: false }).limit(50),
  ]);
  const stats = requestStats([...(open ?? []), ...(recent ?? [])].map((r) => ({
    status: r.status, routesTo: r.routes_to, createdAt: new Date(r.created_at), dueAt: new Date(r.due_at),
    doneAt: "done_at" in r && r.done_at ? new Date(r.done_at as string) : null, typeName: "",
  })), now);
  const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: hotel.timezone ?? "America/New_York" });
  const minsLeft = (iso: string) => Math.round((new Date(iso).getTime() - now.getTime()) / 60_000);

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}`, label: "Room board" }} eyebrow={hotel.name} title="Guest requests"
        description="What guests ask for, sent to whoever handles it: housekeeping requests to the attendant who has the room today, repairs as a work order. Nothing is sent to the guest." />
      <div className="mb-5 grid gap-3 sm:grid-cols-4" data-testid="request-stats">
        <StatTile label="Open" value={stats.open} />
        <StatTile label="Overdue" value={stats.overdue} tone={stats.overdue ? "bad" : "default"} testId="requests-overdue" />
        <StatTile label="On time (24 h)" value={stats.onTimeRate === null ? "—" : `${stats.onTimeRate}%`} />
        <StatTile label="Average time to done" value={stats.avgMinutes === null ? "—" : `${stats.avgMinutes} min`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        <Card title="Log a request" tone="cream" className="lg:col-span-2">
          <ActionForm action={logGuestRequest} submitLabel="Log request" testId="log-request">
            <input type="hidden" name="property_id" value={id} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Room"><Select name="unit_id" required defaultValue="" className="w-full"><option value="">Pick a room</option>{(rooms ?? []).map((r) => <option key={r.id} value={r.id}>{room(r.name)}</option>)}</Select></Field>
              <Field label="Asked for"><Select name="type_id" required defaultValue="" className="w-full"><option value="">Pick one</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
            </div>
            <Field label="Details (optional)" hint="Their words, as they said it. No door or lock codes."><Textarea name="details" rows={2} maxLength={1000} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="How they asked"><Select name="source" defaultValue="front_desk" className="w-full">{Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="urgent" /> Urgent (due within 15 min)</label>
            </div>
          </ActionForm>
        </Card>

        <Card title="Open requests" padded={false} className="lg:col-span-3" testId="open-requests">
          {(open ?? []).length ? (
            <ul className="divide-y divide-line border-t border-line">
              {(open ?? []).map((r) => {
                const left = minsLeft(r.due_at);
                const who = one(r.people as { full_name: string } | null)?.full_name;
                return (
                  <li key={r.id} className="px-5 py-3 text-sm" data-testid="open-request">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span><span className="font-semibold">{room(one(r.units as { name: string } | null)?.name)}</span> · {typeName(one(r.guest_request_types as { name: string; name_i18n: unknown } | null))}
                        {r.priority === "urgent" ? <span className="ml-2"><Badge tone="bad">urgent</Badge></span> : null}</span>
                      <Badge tone={left < 0 ? "bad" : left < 10 ? "warn" : "neutral"}>{left < 0 ? `overdue ${-left} min` : `due ${time(r.due_at)}`}</Badge>
                    </div>
                    {r.details ? <p className="mt-1 whitespace-pre-wrap text-muted">“{r.details}”</p> : null}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="text-muted">{ROUTE[r.routes_to]}{who ? ` · ${who}` : r.routes_to === "housekeeping" ? " · nobody has this room today" : ""}{r.status === "in_progress" ? " · on it" : ""}</span>
                      {r.work_order_id ? <Link className="link" href={`/maintenance/${r.work_order_id}`}>Work order</Link> : null}
                      <span className="flex-1" />
                      {r.status === "open" && !r.work_order_id ? <StatusButton id={r.id} propertyId={id} status="in_progress" label="On it" /> : null}
                      {!r.work_order_id ? <StatusButton id={r.id} propertyId={id} status="done" label="Done" primary /> : null}
                      {manager ? <StatusButton id={r.id} propertyId={id} status="cancelled" label="Cancel" /> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : <div className="p-5"><EmptyState title="No open requests" /></div>}
        </Card>
      </div>

      <Card title="Finished in the last 24 hours" padded={false} className="mt-5" testId="done-requests">
        {(recent ?? []).length ? (
          <ul className="divide-y divide-line border-t border-line">
            {(recent ?? []).map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-2 px-5 py-2.5 text-sm">
                <span>{room(one(r.units as { name: string } | null)?.name)} · {typeName(one(r.guest_request_types as { name: string; name_i18n: unknown } | null))}</span>
                <span className="text-muted">{r.status === "cancelled" ? "cancelled" : `done ${r.done_at ? time(r.done_at) : ""}${one(r.people as { full_name: string } | null)?.full_name ? ` by ${one(r.people as { full_name: string } | null)?.full_name}` : ""}`}
                  {r.status === "done" && r.done_at && r.done_at > r.due_at ? " · late" : ""}</span>
              </li>
            ))}
          </ul>
        ) : <p className="px-5 pb-5 text-sm text-muted">None yet.</p>}
      </Card>

      {manager ? (
        <Card title="Request types" description="What guests can ask for, who handles it and how soon it's due. In English and Spanish." className="mt-5" padded={false} testId="request-types">
          {!own ? (
            <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 text-sm">
              <span className="text-muted">This hotel uses the general list. Make its own copy to change names, routes or times.</span>
              <form action={copyRequestTypes}><input type="hidden" name="property_id" value={id} /><Button type="submit" size="sm" variant="secondary">Make this hotel&apos;s own list</Button></form>
            </div>
          ) : null}
          <ul className="divide-y divide-line border-t border-line">
            {allTypes.types.map((t) => (
              <li key={t.id} className="px-5 py-3">
                {own ? (
                  <ActionForm action={saveRequestType} variant="secondary" className="grid items-end gap-2 !space-y-0 md:grid-cols-[1.4fr_1.4fr_1fr_6rem_auto_auto]">
                    <input type="hidden" name="id" value={t.id} /><input type="hidden" name="property_id" value={id} />
                    <Field label="Name"><Input name="name" defaultValue={t.name} required maxLength={80} /></Field>
                    <Field label="Spanish"><Input name="name_es" defaultValue={t.name_i18n?.es ?? ""} maxLength={80} aria-label={`Spanish: ${t.name}`} /></Field>
                    <Field label="Handled by"><Select name="routes_to" defaultValue={t.routes_to} className="w-full">{Object.entries(ROUTE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
                    <Field label="Due in (min)"><Input name="due_minutes" type="number" min={1} max={1440} defaultValue={t.due_minutes} aria-label={`Due in minutes: ${t.name}`} /></Field>
                    <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" name="active" defaultChecked={t.active} /> On</label>
                  </ActionForm>
                ) : <p className="text-sm"><span className="font-semibold">{t.name}</span> <span className="text-muted">/ {t.name_i18n?.es ?? "—"} · {ROUTE[t.routes_to]} · due in {t.due_minutes} min</span></p>}
              </li>
            ))}
          </ul>
          {own ? (
            <div className="border-t border-line p-5">
              <ActionForm action={saveRequestType} submitLabel="Add type" className="grid items-end gap-2 !space-y-0 md:grid-cols-[1.4fr_1.4fr_1fr_6rem_auto]">
                <input type="hidden" name="id" value="" /><input type="hidden" name="property_id" value={id} />
                <Field label="New type"><Input name="name" required maxLength={80} /></Field>
                <Field label="Spanish"><Input name="name_es" maxLength={80} /></Field>
                <Field label="Handled by"><Select name="routes_to" defaultValue="housekeeping" className="w-full">{Object.entries(ROUTE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
                <Field label="Due in (min)"><Input name="due_minutes" type="number" min={1} max={1440} defaultValue={30} /></Field>
              </ActionForm>
            </div>
          ) : null}
        </Card>
      ) : null}
    </AppShell>
  );
}

function StatusButton({ id, propertyId, status, label, primary }: { id: string; propertyId: string; status: string; label: string; primary?: boolean }) {
  return (
    <form action={setGuestRequestStatus}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="property_id" value={propertyId} /><input type="hidden" name="status" value={status} />
      <Button type="submit" size="sm" variant={primary ? "primary" : "secondary"}>{label}</Button>
    </form>
  );
}
