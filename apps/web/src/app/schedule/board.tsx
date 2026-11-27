"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Conflict } from "@bg/core";
import { Button } from "@/components/ui";
import { assignFromBoard } from "./actions";

export interface BoardJob {
  id: string;
  title: string;
  kind: string;
  property: string;
  propertyId: string;
  day: string; // YYYY-MM-DD local
  timeLabel: string;
  status: string;
  assigneeId: string | null;
  tooShort: boolean;
  openDecisions: number;
}
export interface BoardRow { id: string; label: string; personId: string | null }

const STATUS_STYLE: Record<string, string> = {
  unassigned: "border-amber-500 bg-amber-500/10",
  scheduled: "border-sky-600 bg-sky-600/10",
  accepted: "border-sky-700 bg-sky-700/15",
  in_progress: "border-violet-600 bg-violet-600/10",
  completed: "border-green-600 bg-green-600/10 opacity-70",
  needs_attention: "border-red-600 bg-red-600/10",
  cancelled: "border-gray-400 opacity-50 line-through",
};

export function Board({ days, rows, jobs, rowKey, canAssign }: {
  days: { iso: string; label: string }[];
  rows: BoardRow[];
  jobs: BoardJob[];
  rowKey: "person" | "property";
  canAssign: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [prompt, setPrompt] = useState<{ jobId: string; personId: string; personLabel: string; conflicts: Conflict[] } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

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
    jobs.filter((j) => j.day === day && (rowKey === "person" ? (row.personId ? j.assigneeId === row.personId : !j.assigneeId) : j.propertyId === row.id));

  return (
    <div>
      {message ? <p role="alert" className="mb-2 text-sm text-[var(--danger)]">{message}</p> : null}
      {prompt ? (
        <div role="dialog" aria-label="Schedule conflict" className="mb-3 rounded-xl border border-amber-500 bg-amber-500/10 p-4 text-sm" data-testid="conflict-prompt">
          <p className="mb-2 font-medium">Assigning to {prompt.personLabel} has conflicts:</p>
          <ul className="mb-3 list-disc pl-5">{prompt.conflicts.map((c, i) => <li key={i}>{c.message}</li>)}</ul>
          <div className="flex flex-wrap gap-2">
            <Button onClick={confirm} disabled={pending}>Assign anyway (adds a decision on the job)</Button>
            <Button variant="secondary" onClick={() => setPrompt(null)}>Cancel</Button>
          </div>
        </div>
      ) : null}
      <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
        <table className="w-full min-w-[900px] table-fixed border-collapse text-xs" data-testid="schedule-board">
          <thead>
            <tr>
              <th className="w-40 border-b border-[var(--border)] p-2 text-left">{rowKey === "person" ? "Person" : "Property"}</th>
              {days.map((d) => <th key={d.iso} className="border-b border-l border-[var(--border)] p-2 text-left font-medium">{d.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} data-testid={`row-${row.label}`}>
                <th className="border-b border-[var(--border)] p-2 text-left align-top font-medium">{row.label}</th>
                {days.map((d) => (
                  <td
                    key={d.iso}
                    className="h-20 border-b border-l border-[var(--border)] p-1 align-top"
                    onDragOver={(e) => { if (canAssign && rowKey === "person") e.preventDefault(); }}
                    onDrop={(e) => { e.preventDefault(); drop(e.dataTransfer.getData("text/job"), row); }}
                  >
                    <div className="space-y-1">
                      {cellJobs(row, d.iso).map((j) => (
                        <Link
                          key={j.id}
                          href={`/jobs/${j.id}`}
                          draggable={canAssign}
                          onDragStart={(e) => e.dataTransfer.setData("text/job", j.id)}
                          data-testid={`job-${j.id}`}
                          className={`block rounded border-l-4 px-1.5 py-1 ${STATUS_STYLE[j.status] ?? ""}`}
                        >
                          <span className="block truncate font-medium">{rowKey === "person" ? j.property : j.title}</span>
                          <span className="block truncate text-[var(--muted)]">{j.timeLabel}</span>
                          {j.tooShort ? <span className="text-[var(--danger)]">⚠ window too short</span> : null}
                          {j.openDecisions > 0 ? <span className="ml-1 rounded bg-red-600 px-1 text-white" data-testid="job-decision-badge">decision</span> : null}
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
      {canAssign && rowKey === "person" ? <p className="mt-2 text-xs text-[var(--muted)]">Drag a job onto a person to assign it. On a phone, open the job and use Assign.</p> : null}
    </div>
  );
}
