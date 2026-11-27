"use client";
import { useActionState, useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { runTestJob, type TestJobState } from "../actions";

export function TestJob() {
  const [state, action, pending] = useActionState<TestJobState, FormData>(runTestJob, { status: "idle" });
  const [jobState, setJobState] = useState<string | null>(null);
  const [output, setOutput] = useState<unknown>(null);

  useEffect(() => {
    if (state.status !== "queued" || !state.jobId) return;
    let stop = false;
    const tick = async () => {
      const res = await fetch(`/api/system/test-job?id=${state.jobId}`);
      const body = (await res.json()) as { state?: string; output?: unknown };
      if (stop) return;
      setJobState(body.state ?? "unknown");
      setOutput(body.output ?? null);
      if (body.state !== "completed" && body.state !== "failed") setTimeout(tick, 1000);
    };
    tick();
    return () => { stop = true; };
  }, [state]);

  return (
    <form action={action} className="space-y-3">
      <p className="text-sm text-[var(--muted)]">Sends a small job to the always-on worker and waits for it to finish.</p>
      <Button type="submit" disabled={pending}>Run test job</Button>
      {state.status === "error" ? <p className="text-sm text-[var(--danger)]">{state.message}</p> : null}
      {state.status === "queued" ? (
        <p className="text-sm" data-testid="job-state">Job status: <strong>{jobState ?? "created"}</strong></p>
      ) : null}
      {output ? <pre className="overflow-x-auto rounded bg-black/5 p-2 text-xs">{JSON.stringify(output, null, 2)}</pre> : null}
    </form>
  );
}
