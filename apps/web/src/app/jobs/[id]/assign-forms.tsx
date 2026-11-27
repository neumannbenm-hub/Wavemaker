"use client";
import { useActionState } from "react";
import { Button, Select } from "@/components/ui";
import { assignOnJobPage, requestAssignmentApproval, type AssignState } from "../actions";

export function AssignForms({ jobId, people, currentId }: { jobId: string; people: { id: string; name: string }[]; currentId: string | null }) {
  const [state, action, pending] = useActionState<AssignState, FormData>(assignOnJobPage, { status: "idle" });
  const [reqState, reqAction, reqPending] = useActionState<AssignState, FormData>(requestAssignmentApproval, { status: "idle" });
  return (
    <div className="space-y-3">
      <form action={action} className="space-y-2" data-testid="assign-form">
        <input type="hidden" name="job_id" value={jobId} />
        <label className="block text-sm">Assign to
          <Select name="person_id" defaultValue={currentId ?? ""} className="w-full">
            <option value="" disabled>Pick a person</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </label>
        {state.status === "conflicts" ? (
          <div className="rounded-lg border border-amber-500 bg-amber-500/10 p-3 text-sm" data-testid="assign-conflicts">
            <p className="font-medium">Conflicts:</p>
            <ul className="list-disc pl-5">{state.conflicts?.map((c, i) => <li key={i}>{c.message}</li>)}</ul>
            <label className="mt-2 flex items-center gap-2"><input type="checkbox" name="force" value="yes" /> Assign anyway (adds a decision on this job)</label>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>Check and assign</Button>
          <Button type="submit" variant="secondary" formAction={reqAction} disabled={reqPending}>Ask for approval instead</Button>
        </div>
        {state.status === "ok" ? <p role="status" className="text-sm text-green-700 dark:text-green-400">{state.message}</p> : null}
        {state.status === "error" ? <p role="alert" className="text-sm text-[var(--danger)]">{state.message}</p> : null}
        {reqState.status !== "idle" ? <p className="text-sm">{reqState.message}</p> : null}
      </form>
    </div>
  );
}
