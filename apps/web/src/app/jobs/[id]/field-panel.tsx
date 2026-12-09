import { Button, Card } from "@/components/ui";
import { acceptJob, checkIn } from "./field-actions";

/** What the assigned person sees: accept, check in, then the checklist (Phase 1g). */
export async function FieldPanel({ jobId, status }: { jobId: string; status: string }) {
  return (
    <Card title="Your job" className="mt-4">
      <div className="flex flex-wrap gap-2" data-testid="field-panel">
        {status === "scheduled" ? (
          <form action={acceptJob}><input type="hidden" name="job_id" value={jobId} /><Button type="submit" variant="secondary">Accept</Button></form>
        ) : null}
        {["scheduled", "accepted"].includes(status) ? (
          <form action={checkIn}><input type="hidden" name="job_id" value={jobId} /><Button type="submit">Check in</Button></form>
        ) : null}
        {status === "in_progress" ? <a href={`/field/jobs/${jobId}`} className="inline-flex min-h-10 items-center rounded-brand bg-accent px-4 text-sm font-semibold text-accent-fg">Open checklist</a> : null}
      </div>
    </Card>
  );
}
