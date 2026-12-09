"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Conflict } from "@bg/core";
import { CategoryDot } from "@/components/category-badge";
import { Button } from "@/components/ui";
import { assignFromBoard } from "./actions";

export interface BoardJob {
  id: string;
  title: string;
  kind: string;
  categoryId: string | null;
  categoryName: string;
  categoryColor: string;
  property: string;
  propertyId: string;
  day: string; // YYYY-MM-DD local
  timeLabel: string;
  startLabel: string;
  status: string;
  assigneeId: string | null;
  tooShort: boolean;
  openDecisions: number;
}
export interface BoardRow { id: string; label: string; personId: string | null; color?: string }

export const STATUS_STYLE: Record<string, string> = {
  unassigned: "border-warn bg-warn-soft",
  scheduled: "border-info bg-info-soft",
  accepted: "border-info bg-info-soft",
  in_progress: "border-violet bg-violet-soft",
  completed: "border-good bg-good-soft opacity-75",
  needs_attention: "border-danger bg-danger-soft",
  cancelled: "border-line bg-subtle opacity-60 line-through",
};
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(-2).map((w) => w[0]).join("").toUpperCase();

export function Board({ days, rows, jobs, rowKey, canAssign, today }: {
  days: { iso: string; label: string; short?: boolean }[];
  today: string;
  rows: BoardRow[];
  jobs: BoardJob[];
  rowKey: "person" | "property" | "category";
  canAssign: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [prompt, setPrompt] = useState<{ jobId: string; personId: string; personLabel: string; conflicts: Conflict[] } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  function drop(jobId: string, row: BoardRow) {
    if (!canAssign || rowKey !== "person" || !row.personId) return;
    setMessage(null);
    start(async () => {
      const res = await assignFromBoard({ jobId, personId: row.personId! });
      if (!res.ok) return setMessage(res.message);
      if (!res.assigned) return setPrompt({ jobId, personId: row.personId!, personLabel: row.label, conflicts: res.conflicts });
      router.refresh();
    });
  }

  function confirm() {
    if (!prompt) return;
    start(async () => {
      const res = await assignFromBoard({ jobId: prompt.jobId, personId: prompt.personId, force: true });
      setPrompt(null);
      if (!res.ok) setMessage(res.message);
      router.refresh();
    });
  }

  const cellJobs = (row: BoardRow, day: string) =>
    jobs.filter((j) => j.day === day && (rowKey === "person" ? (row.personId ? j.assigneeId === row.personId : !j.assigneeId)
      : rowKey === "category" ? j.categoryId === row.id : j.propertyId === row.id));

  return (
    <div>
      {message ? <p role="alert" className="mb-2 text-sm text-danger">{message}</p> : null}
      {prompt ? (
        <div role="dialog" aria-label="Schedule conflict" className="mb-3 rounded-brand border border-warn/40 bg-warn-soft p-4 text-sm" data-testid="conflict-prompt">
          <p className="mb-2 font-medium">Assigning to {prompt.personLabel} has conflicts:</p>
          <ul className="mb-3 list-disc pl-5">{prompt.conflicts.map((c, i) => <li key={i}>{c.message}</li>)}</ul>
          <div className="flex flex-wrap gap-2">
            <Button onClick={confirm} disabled={pending}>Assign anyway (adds a decision on the job)</Button>
            <Button variant="secondary" onClick={() => setPrompt(null)}>Cancel</Button>
          </div>
        </div>
      ) : null}
      <div className="overflow-x-auto rounded-brand border border-line bg-card shadow-[var(--shadow)]">
        <table className="w-full min-w-[900px] table-fixed border-collapse text-xs" data-testid="schedule-board">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 w-44 border-b border-line bg-subtle p-3 text-left text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">{rowKey === "person" ? "Person" : rowKey === "category" ? "Category" : "Property"}</th>
              {days.map((d) => (
                <th key={d.iso} className={`border-b border-l border-line p-3 text-left text-[11px] font-semibold uppercase tracking-[0.1em] ${d.short ? "bg-danger-soft text-danger" : d.iso === today ? "bg-accent-soft text-accent" : "bg-subtle text-muted"}`}>
                  {d.iso === today ? <span className="mb-0.5 block text-[10px]">Today</span> : null}{d.label}{d.short ? <span className="mt-0.5 block normal-case tracking-normal" data-testid="day-short">Short-staffed</span> : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} data-testid={`row-${row.label}`}>
                <th className={`sticky left-0 z-10 border-b border-line bg-card p-3 text-left align-top text-sm font-semibold ${row.personId === null && rowKey === "person" ? "text-warn" : ""}`}>
                  <span className="flex items-center gap-2">
                    {rowKey === "person" ? (
                      <span className={`grid size-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${row.personId ? "bg-info-soft text-info" : "bg-warn-soft text-warn"}`} aria-hidden>{row.personId ? initials(row.label) : "?"}</span>
                    ) : row.color ? <CategoryDot color={row.color} /> : null}
                    <span className="min-w-0">
                      <span className="block truncate">{row.label}</span>
                      <span className="block text-[11px] font-normal text-muted">{(() => { const n = days.reduce((c, d) => c + cellJobs(row, d.iso).length, 0); return `${n} job${n === 1 ? "" : "s"}`; })()}</span>
                    </span>
                  </span>
                </th>
                {days.map((d) => (
                  <td
                    key={d.iso}
                    className={`h-24 border-b border-l border-line p-1.5 align-top transition-colors ${over === `${row.id}:${d.iso}` ? "bg-accent-soft ring-2 ring-inset ring-accent/40" : d.iso === today ? "bg-accent-soft/30" : ""}`}
                    onDragOver={(e) => { if (canAssign && rowKey === "person" && row.personId) { e.preventDefault(); setOver(`${row.id}:${d.iso}`); } }}
                    onDragLeave={() => setOver(null)}
                    onDrop={(e) => { e.preventDefault(); setOver(null); drop(e.dataTransfer.getData("text/job"), row); }}
                  >
                    <div className="space-y-1">
                      {cellJobs(row, d.iso).map((j) => (
                        <Link
                          key={j.id}
                          href={`/jobs/${j.id}`}
                          draggable={canAssign}
                          onDragStart={(e) => e.dataTransfer.setData("text/job", j.id)}
                          data-testid={`job-${j.id}`}
                          className={`block rounded-brand border-l-4 px-2 py-1.5 shadow-sm transition hover:-translate-y-px hover:shadow-md ${canAssign ? "cursor-grab active:cursor-grabbing" : ""} ${STATUS_STYLE[j.status] ?? ""}`}
                        >
                          <span className="block truncate text-[11px] font-semibold text-muted" title={j.timeLabel}>{j.startLabel}</span>
                          <span className="flex items-center gap-1.5 truncate text-[13px] font-semibold">{rowKey !== "category" ? <CategoryDot color={j.categoryColor} /> : null}<span className="truncate">{rowKey === "property" ? j.title : j.property}</span></span>
                          {rowKey === "person" ? <span className="block truncate text-[11px] text-muted">{j.categoryName}</span> : null}
                          {j.tooShort ? <span className="block font-semibold text-danger">⚠ window too short</span> : null}
                          {j.openDecisions > 0 ? <span className="mt-0.5 inline-block rounded-full bg-danger px-1.5 text-[10px] font-bold uppercase tracking-wide text-white dark:text-[#26323e]" data-testid="job-decision-badge">decision</span> : null}
                        </Link>
                      ))}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted">
        {([["unassigned", "Unassigned"], ["scheduled", "Scheduled"], ["in_progress", "In progress"], ["completed", "Done"], ["needs_attention", "Needs attention"]] as const).map(([k, l]) => (
          <span key={k} className="flex items-center gap-1.5"><span className={`inline-block h-3 w-3 rounded-sm border-l-4 ${STATUS_STYLE[k]}`} />{l}</span>
        ))}
      </div>
      {canAssign && rowKey === "person" ? <p className="mt-2 text-xs text-muted">Drag a job onto a person to assign it. On a phone, open the job and use Assign.</p> : null}
    </div>
  );
}
