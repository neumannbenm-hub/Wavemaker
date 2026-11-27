"use client";
import { useActionState } from "react";
import { Badge, Button } from "@/components/ui";
import { answerDecision, type AnswerState } from "@/app/decisions/actions";

export interface DecisionView {
  id: string;
  title: string;
  context: string;
  recommendation: string;
  options: { id: string; label: string; type?: string }[];
  status: string;
  urgency: string;
  dueAt: string | null;
  answer: { option?: string; text?: string } | null;
  answeredBy: string | null;
  answeredAt: string | null;
  executionResult: Record<string, unknown> | null;
  canAnswer: boolean;
  linked: { type: string; id: string; label?: string }[];
}

const URGENCY_TONE = { low: "neutral", normal: "neutral", high: "warn", urgent: "bad" } as const;

/** One reusable card that shows and answers a decision on its home page. */
export function DecisionCard({ d }: { d: DecisionView }) {
  const [state, action, pending] = useActionState<AnswerState, FormData>(answerDecision, { status: "idle" });
  const open = d.status === "open";
  return (
    <section id={`decision-${d.id}`} className={`rounded-xl border p-4 ${open ? "border-amber-500 bg-amber-500/5" : "border-[var(--border)]"}`} data-testid="decision-card">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">{d.title}</h3>
        <Badge tone={open ? URGENCY_TONE[d.urgency as keyof typeof URGENCY_TONE] ?? "neutral" : "good"}>{open ? `${d.urgency} · open` : d.status}</Badge>
        {d.dueAt && open ? <span className="text-xs text-[var(--muted)]">Due {new Date(d.dueAt).toLocaleString()}</span> : null}
      </div>
      {d.context ? <p className="mb-2 whitespace-pre-wrap text-sm">{d.context}</p> : null}
      {d.recommendation ? <p className="mb-3 text-sm"><strong>Recommendation:</strong> {d.recommendation}</p> : null}
      {d.linked.length > 0 ? (
        <p className="mb-3 text-xs text-[var(--muted)]">
          Linked: {d.linked.map((l, i) => <a key={i} className="underline" href={l.type === "job" ? `/jobs/${l.id}` : l.type === "person" ? `/people/${l.id}` : "#"}>{l.label ?? l.type}{i < d.linked.length - 1 ? ", " : ""}</a>)}
        </p>
      ) : null}
      {open && d.canAnswer ? (
        <form action={action} className="space-y-2">
          <input type="hidden" name="decision_id" value={d.id} />
          <div className="flex flex-wrap gap-2">
            {d.options.map((o) => (
              <Button key={o.id} type="submit" name="option" value={o.id} variant={o.type === "approve" ? "primary" : "secondary"} disabled={pending}>{o.label}</Button>
            ))}
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer underline">Answer in your own words</summary>
            <textarea name="text" rows={2} className="mt-2 w-full rounded-lg border border-[var(--border)] bg-transparent p-2" aria-label="Your answer" />
            <Button type="submit" name="option" value="typed_answer" variant="secondary" disabled={pending}>Send answer</Button>
          </details>
          {state.status === "error" ? <p role="alert" className="text-sm text-[var(--danger)]">{state.message}</p> : null}
        </form>
      ) : null}
      {open && !d.canAnswer ? <p className="text-sm text-[var(--muted)]">Waiting for an answer from the person it&apos;s assigned to.</p> : null}
      {!open && d.answer ? (
        <p className="text-sm" data-testid="decision-answer">
          Answered <strong>{d.options.find((o) => o.id === d.answer?.option)?.label ?? d.answer.option}</strong>
          {d.answer.text ? `: “${d.answer.text}”` : ""} by {d.answeredBy ?? "someone"}{d.answeredAt ? ` on ${new Date(d.answeredAt).toLocaleString()}` : ""}.
          {d.executionResult?.error ? <span className="text-[var(--danger)]"> Carrying it out failed: {String(d.executionResult.error)}</span> : null}
        </p>
      ) : null}
    </section>
  );
}
