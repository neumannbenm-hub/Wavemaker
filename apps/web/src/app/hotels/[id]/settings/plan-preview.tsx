"use client";
import { useActionState } from "react";
import { Badge, Button } from "@/components/ui";
import { runTaskPlan, type PreviewState } from "../../actions";

const fmt = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

/** Preview (dry run) and apply today's and tomorrow's room tasks. */
export function PlanPreview({ propertyId }: { propertyId: string }) {
  const [state, action, pending] = useActionState<PreviewState, FormData>(runTaskPlan, { status: "idle" });
  return (
    <div data-testid="plan-preview">
      <form action={action} className="flex flex-wrap gap-2">
        <input type="hidden" name="property_id" value={propertyId} />
        <Button type="submit" name="mode" value="preview" variant="secondary" disabled={pending}>Preview today &amp; tomorrow</Button>
        <Button type="submit" name="mode" value="apply" disabled={pending}>Apply now</Button>
      </form>
      {state.status === "error" ? <p role="alert" className="mt-3 text-sm text-danger">{state.message}</p> : null}
      {state.status === "ok" ? <p role="status" className="mt-3 text-sm font-semibold text-good">{state.message}</p> : null}
      {state.counts ? (
        <p className="mt-2 flex flex-wrap gap-2 text-sm" data-testid="preview-counts">
          <Badge tone="good">{state.counts.create} new</Badge><Badge tone="info">{state.counts.change} changed</Badge><Badge tone="warn">{state.counts.cancel} cancelled</Badge>
        </p>
      ) : null}
      {state.plan ? (
        <ul className="mt-3 max-h-80 divide-y divide-line overflow-y-auto rounded-brand border border-line text-sm" data-testid="preview-plan">
          {state.plan.map((t) => (
            <li key={t.key} className="flex flex-wrap justify-between gap-2 px-3 py-2">
              <span>{t.title}</span><span className="text-muted">{fmt(t.windowStart)} · {t.minutes} min</span>
            </li>
          ))}
          {state.plan.length === 0 ? <li className="px-3 py-2 text-muted">No room tasks for today or tomorrow.</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
