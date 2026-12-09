import type { ReactNode } from "react";
import { Icon } from "@/components/shell/icons";

/*
 * Pieces for the staff phone screens: big, high-contrast, one glance.
 * Colors come from the tokens in globals.css.
 */

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** "2 h 15 min" / "45 min". */
export function fmtDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

export function ProgressBar({ done, total, tone = "good", className = "", label }: { done: number; total: number; tone?: "good" | "accent"; className?: string; label?: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className={cx("h-2.5 w-full overflow-hidden rounded-full bg-subtle ring-1 ring-inset ring-line", className)}
      role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={label}>
      <div className={cx("h-full rounded-full transition-[width]", tone === "good" ? "bg-good" : "bg-accent")} style={{ width: `${pct}%` }} />
    </div>
  );
}

export type WorkState = "todo" | "working" | "paused" | "done" | "skipped";
const TILE: Record<WorkState, string> = {
  todo: "bg-subtle text-fg ring-line",
  working: "bg-violet-soft text-violet ring-violet/30",
  paused: "bg-warn-soft text-warn ring-warn/30",
  done: "bg-good-soft text-good ring-good/30",
  skipped: "bg-subtle text-muted ring-line",
};
const PILL: Record<WorkState, string> = {
  todo: "bg-subtle text-muted",
  working: "bg-violet-soft text-violet",
  paused: "bg-warn-soft text-warn",
  done: "bg-good-soft text-good",
  skipped: "bg-subtle text-muted",
};

/** The big room number, colored by where the work is. */
export function RoomNumber({ name, state, size = "md" }: { name: string; state: WorkState; size?: "md" | "lg" }) {
  const long = name.length > 4;
  return (
    <span className={cx("relative grid shrink-0 place-items-center rounded-brand font-display leading-none ring-1 ring-inset",
      size === "lg" ? "size-20" : "size-16", long ? "text-base" : size === "lg" ? "text-3xl" : "text-2xl", TILE[state])}>
      {name}
      {state === "done" ? <span className="absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full bg-good text-white ring-2 ring-card dark:text-[#26323e]"><Icon name="check" className="size-4" /></span> : null}
    </span>
  );
}

export function StatePill({ state, children }: { state: WorkState; children: ReactNode }) {
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold", PILL[state])}>
    {state === "working" ? <span className="size-1.5 animate-pulse rounded-full bg-current" /> : null}{children}</span>;
}

export function stateOf(status: string, working = true): WorkState {
  if (status === "completed") return "done";
  if (status === "cancelled") return "skipped";
  if (status === "in_progress") return working ? "working" : "paused";
  return "todo";
}

export const TASK_ICON: Record<string, string> = {
  departure: "door", stayover: "bed", arrival: "door", room_move: "door", inspection: "inspect", reclean: "sparkle", deep_clean: "sparkle",
};
