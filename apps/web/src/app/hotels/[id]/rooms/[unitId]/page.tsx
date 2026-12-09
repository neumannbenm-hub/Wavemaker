import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { LiveRefresh } from "@/components/live-refresh";
import { Badge, Card, DataList, Field, Input, PageHeader } from "@/components/ui";
import { isManager, requireAccess } from "@/lib/access";
import { loadBoard, OCC_LABEL, STATUS_LABEL } from "@/lib/server/hotel-board";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { STATUS_TEXT, STATUS_TILE } from "@/lib/hotel-ui";
import { setRoomStatus, skipTask, toggleDnd } from "../../../actions";

export default async function RoomPage({ params }: { params: Promise<{ id: string; unitId: string }> }) {
  const access = await requireAccess();
  const { id, unitId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f-]{36}$/.test(unitId)) notFound();
  const supabase = await createSupabaseServerClient();
  const board = await loadBoard(supabase, id);
  const room = board?.rooms.find((r) => r.id === unitId);
  if (!board || !room) notFound();
  const manager = isManager(access);
  const [{ data: history }, { data: wos }, { data: tasks }] = await Promise.all([
    supabase.from("room_status_history").select("id, from_status, to_status, dnd, note, source, created_at, changed_by, people:changed_by(full_name)")
      .eq("unit_id", unitId).order("created_at", { ascending: false }).limit(20),
    supabase.from("items").select("id, title, status, priority").eq("unit_id", unitId).eq("type", "work_order").is("archived_at", null).order("created_at", { ascending: false }).limit(10),
    supabase.from("jobs").select("id, title, task_type, status, skip_reason, assignee_person_id, people:assignee_person_id(full_name)").eq("unit_id", unitId)
      .not("task_type", "is", null).is("archived_at", null).gte("window_start", `${board.today}T00:00:00Z`).lt("window_start", `${board.today}T23:59:59Z`).order("priority_rank"),
  ]);
  const ooo = room.status === "out_of_order" || room.status === "out_of_service";
  const next: { status: string; label: string; manager?: boolean }[] = ooo
    ? [{ status: "dirty", label: "Back in service (dirty)", manager: true }]
    : [
      ...(room.status !== "in_progress" ? [{ status: "in_progress", label: "Start cleaning" }] : []),
      ...(room.status !== "clean" ? [{ status: "clean", label: "Mark clean" }] : []),
      ...(room.status !== "inspected" ? [{ status: "inspected", label: "Mark inspected", manager: true }] : []),
      ...(room.status !== "dirty" ? [{ status: "dirty", label: "Mark dirty" }] : []),
    ];

  return (
    <AppShell access={access}>
      <PageHeader back={{ href: `/hotels/${id}`, label: "Room board" }} eyebrow={`${board.hotel.name} · ${room.zoneName}`} title={`Room ${room.name}`} testId="room-title"
        description={room.roomType ?? undefined} actions={<LiveRefresh table="units" propertyId={id} />}>
        <div className="flex flex-wrap gap-2">
          <span className={`rounded-full border px-3 py-1 text-sm font-semibold ${STATUS_TILE[room.status]} ${STATUS_TEXT[room.status]}`} data-testid="room-status">{STATUS_LABEL[room.status]}</span>
          <Badge>{OCC_LABEL[room.occupancy]}</Badge>
          {room.dnd ? <Badge tone="bad">Do not disturb</Badge> : null}
        </div>
      </PageHeader>

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <Card title="Update this room">
            <div className="flex flex-wrap gap-2" data-testid="room-actions">
              {next.filter((n) => !n.manager || manager).map((n) => (
                <ActionForm key={n.status} action={setRoomStatus} submitLabel={n.label} variant={n.status === "clean" || n.status === "inspected" ? "primary" : "secondary"} className="!space-y-0">
                  <input type="hidden" name="unit_id" value={room.id} /><input type="hidden" name="property_id" value={id} />
                  <input type="hidden" name="status" value={n.status} /><input type="hidden" name="note" value="" />
                </ActionForm>
              ))}
              <ActionForm action={toggleDnd} submitLabel={room.dnd ? "Clear do not disturb" : "Do not disturb"} variant="secondary" className="!space-y-0">
                <input type="hidden" name="unit_id" value={room.id} /><input type="hidden" name="property_id" value={id} />
                <input type="hidden" name="dnd" value={room.dnd ? "off" : "on"} />
              </ActionForm>
            </div>
            {manager && !ooo ? (
              <details className="panel mt-4">
                <summary>Take out of order</summary>
                <ActionForm action={setRoomStatus} submitLabel="Take out of order" testId="ooo-form">
                  <input type="hidden" name="unit_id" value={room.id} /><input type="hidden" name="property_id" value={id} />
                  <input type="hidden" name="status" value="out_of_order" />
                  <Field label="Why?" hint="Opens a work order for this room."><Input name="note" required maxLength={500} placeholder="e.g. Bathroom leak" /></Field>
                </ActionForm>
              </details>
            ) : null}
            {ooo && room.oooReason ? <p className="mt-3 text-sm"><strong>Out of order:</strong> {room.oooReason}</p> : null}
          </Card>
          <Card title="Today's tasks" padded={false}>
            <ul className="divide-y divide-line border-t border-line text-sm" data-testid="room-tasks">
              {(tasks ?? []).map((t) => {
                const who = Array.isArray(t.people) ? t.people[0] : t.people;
                const canSkip = t.task_type !== "inspection" && ["unassigned", "scheduled", "accepted"].includes(t.status) && (manager || t.assignee_person_id === access.person_id);
                return (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                    <span><Link className="link font-semibold" href={manager ? `/jobs/${t.id}` : `/field/jobs/${t.id}`}>{t.title}</Link>
                      <span className="block text-muted">{who?.full_name ?? "Unassigned"} · {t.skip_reason ? `skipped (${t.skip_reason.replace("_", " ")})` : t.status.replace("_", " ")}</span></span>
                    {canSkip ? (
                      <ActionForm action={skipTask} submitLabel="Skip" variant="secondary" className="flex items-center gap-2 !space-y-0">
                        <input type="hidden" name="job_id" value={t.id} /><input type="hidden" name="property_id" value={id} /><input type="hidden" name="unit_id" value={room.id} />
                        <select name="reason" defaultValue={room.dnd ? "dnd" : "guest_declined"} aria-label="Why skip" className="min-h-9 rounded-brand border border-line bg-card px-2 text-sm">
                          <option value="guest_declined">Guest declined</option><option value="dnd">Do not disturb</option><option value="not_needed">Not needed</option>
                        </select>
                      </ActionForm>
                    ) : null}
                  </li>
                );
              })}
              {(tasks ?? []).length === 0 ? <li className="px-5 py-3 text-muted">No tasks for this room today.</li> : null}
            </ul>
          </Card>
          <Card title="History" padded={false}>
            <ul className="divide-y divide-line border-t border-line text-sm" data-testid="room-history">
              {(history ?? []).map((h) => {
                const who = Array.isArray(h.people) ? h.people[0] : h.people;
                return (
                  <li key={h.id} className="flex flex-wrap justify-between gap-2 px-5 py-2.5">
                    <span>{h.from_status && h.from_status !== h.to_status ? `${STATUS_LABEL[h.from_status]} → ` : ""}<strong>{STATUS_LABEL[h.to_status]}</strong>{h.note ? ` · ${h.note}` : ""}</span>
                    <span className="text-muted">{who?.full_name ?? (h.changed_by ? "A supervisor" : h.source === "pms" ? "Booking system" : "System")} · {new Date(h.created_at).toLocaleString()}</span>
                  </li>
                );
              })}
              {(history ?? []).length === 0 ? <li className="px-5 py-3 text-muted">No changes yet.</li> : null}
            </ul>
          </Card>
        </div>
        <div className="space-y-5 lg:col-span-2">
          <Card title="Today">
            <DataList items={[
              { label: "Occupancy", value: OCC_LABEL[room.occupancy] },
              { label: "Departure", value: room.departure ?? "—" },
              { label: "Arrival", value: room.arrival ?? "—" },
              { label: "Guests", value: room.guests ?? "—" },
              { label: "Attendant", value: room.attendant ?? "—" },
              { label: "Booking system says", value: room.pmsStatus ?? "—" },
            ]} />
          </Card>
          <Card title="Work orders" padded={false}>
            <ul className="divide-y divide-line border-t border-line text-sm">
              {(wos ?? []).map((w) => <li key={w.id}><Link href={`/maintenance/${w.id}`} className="flex justify-between px-5 py-2.5 hover:bg-subtle"><span>{w.title}</span><Badge tone={w.status === "done" ? "good" : "warn"}>{w.status.replace("_", " ")}</Badge></Link></li>)}
              {(wos ?? []).length === 0 ? <li className="px-5 py-3 text-muted">None.</li> : null}
            </ul>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
