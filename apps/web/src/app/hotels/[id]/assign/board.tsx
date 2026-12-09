"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge, Notice } from "@/components/ui";
import { assignHkTask } from "../../actions";

export interface HkTask { id: string; title: string; room: string; zone: string; type: string; minutes: number; credits: number | null; rank: number; status: string; assigneeId: string | null; time: string }
export interface Attendant { id: string; name: string; available: number }

const TYPE_LABEL: Record<string, string> = { departure: "Checkout", stayover: "Stayover", arrival: "Pre-arrival", room_move: "Room move", inspection: "Inspection" };

/** Drag a room onto an attendant (or back to Unassigned). Workload is checked on every drop. */
export function AssignBoard({ propertyId, tasks, attendants, measure }: { propertyId: string; tasks: HkTask[]; attendants: Attendant[]; measure: "minutes" | "credits" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "good" | "warn" | "bad"; text: string } | null>(null);
  const drop = (jobId: string, personId: string | null) => start(async () => {
    const res = await assignHkTask({ jobId, personId, propertyId });
    setMsg(!res.ok ? { tone: "bad", text: res.message ?? "Couldn't assign." } : res.overloaded ? { tone: "warn", text: res.message ?? "Over their hours." } : null);
    router.refresh();
  });
  const load = (list: HkTask[]) => (measure === "credits"
    ? `${Math.round(list.reduce((a, t) => a + (t.credits ?? 0), 0) * 10) / 10} credits`
    : `${list.reduce((a, t) => a + t.minutes, 0)} min`);
  const column = (personId: string | null, title: React.ReactNode, list: HkTask[], footer?: React.ReactNode) => (
    <section key={personId ?? "none"} data-testid={`assign-col-${personId ?? "unassigned"}`}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); drop(e.dataTransfer.getData("text/job"), personId); }}
      className={`min-h-40 rounded-brand border border-line bg-card p-3 shadow-[var(--shadow)] ${pending ? "opacity-70" : ""}`}>
      <header className="mb-2">{title}</header>
      <ul className="space-y-1.5">
        {list.sort((a, b) => a.rank - b.rank || a.room.localeCompare(b.room, undefined, { numeric: true }) || a.id.localeCompare(b.id)).map((t) => (
          <li key={t.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/job", t.id)} data-testid={`task-${t.room}-${t.type}`}
            className={`cursor-grab rounded-[6px] border-l-[3px] px-2 py-1.5 text-sm active:cursor-grabbing ${t.type === "inspection" ? "border-good bg-good-soft" : t.rank < 2000 ? "border-warn bg-warn-soft" : "border-info bg-info-soft"}`}>
            <span className="flex items-center justify-between gap-2 font-semibold"><span>Room {t.room}</span><span className="text-xs font-normal text-muted">{measure === "credits" && t.credits !== null ? `${t.credits} cr` : `${t.minutes} min`}</span></span>
            <span className="block text-xs text-muted">{TYPE_LABEL[t.type] ?? t.type} · {t.zone} · {t.time}{t.status !== "unassigned" && t.status !== "scheduled" ? ` · ${t.status.replace("_", " ")}` : ""}</span>
          </li>
        ))}
      </ul>
      {footer}
    </section>
  );
  return (
    <div>
      {msg ? <div className="mb-3"><Notice tone={msg.tone} role={msg.tone === "bad" ? "alert" : "status"}>{msg.text}</Notice></div> : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {column(null, <h2 className="text-lg">Unassigned <Badge tone={tasks.some((t) => !t.assigneeId) ? "warn" : "good"}>{tasks.filter((t) => !t.assigneeId).length}</Badge></h2>, tasks.filter((t) => !t.assigneeId))}
        {attendants.map((a) => {
          const mine = tasks.filter((t) => t.assigneeId === a.id);
          const minutes = mine.reduce((x, t) => x + t.minutes, 0);
          const over = minutes > a.available;
          return column(a.id, (
            <div>
              <h2 className="text-lg">{a.name}</h2>
              <p className={`text-xs font-semibold ${over ? "text-danger" : "text-muted"}`} data-testid={`load-${a.name}`}>{load(mine)} · {a.available} min available{over ? " · over" : ""}</p>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-subtle"><div className={`h-full ${over ? "bg-danger" : "bg-good"}`} style={{ width: `${Math.min(100, a.available ? (minutes / a.available) * 100 : 100)}%` }} /></div>
            </div>
          ), mine);
        })}
      </div>
      <p className="mt-3 text-xs text-muted">Drag a room onto an attendant. Orange rooms have a guest arriving today (earliest arrival first). On a phone, use &ldquo;Give a floor to…&rdquo; above.</p>
    </div>
  );
}
