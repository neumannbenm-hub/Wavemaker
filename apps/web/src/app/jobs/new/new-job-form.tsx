"use client";
import Link from "next/link";
import { useActionState } from "react";
import { Button, Input, Select } from "@/components/ui";
import { createJobs, type NewJobState } from "../actions";

export function NewJobForm({ properties }: { properties: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<NewJobState, FormData>(createJobs, { status: "idle" });
  if (state.status === "confirm") {
    return (
      <form action={action} className="space-y-3" data-testid="bulk-confirm">
        {Object.entries(state.values ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {(state.propertyIds ?? []).map((id) => <input key={id} type="hidden" name="property_ids" value={id} />)}
        <input type="hidden" name="confirmed" value="yes" />
        <p className="font-medium">{state.message}</p>
        <ul className="list-disc pl-5 text-sm">{state.properties?.map((p) => <li key={p}>{p}</li>)}</ul>
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>Confirm and create jobs</Button>
          <Link href="/jobs/new" className="rounded-brand border border-line px-4 py-2 text-sm">Start over</Link>
        </div>
      </form>
    );
  }
  return (
    <form action={action} className="space-y-3" data-testid="new-job-form">
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block text-sm">Type
          <Select name="kind" defaultValue="inspection" className="w-full">
            <option value="inspection">Inspection</option><option value="maintenance">Maintenance</option>
            <option value="winterization">Winterization</option><option value="seasonal">Seasonal project</option><option value="other">Other</option>
          </Select>
        </label>
        <label className="block text-sm">Title<Input name="title" required maxLength={200} placeholder="e.g. Winterize plumbing" /></label>
        <label className="block text-sm">Date<Input name="date" type="date" required /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">From<Input name="start_time" type="time" defaultValue="09:00" required /></label>
          <label className="block text-sm">Until<Input name="end_time" type="time" defaultValue="17:00" required /></label>
        </div>
        <label className="block text-sm">Length (minutes)<Input name="estimated_minutes" type="number" min={15} defaultValue={120} required /></label>
        <label className="block text-sm">Skills needed (comma separated)<Input name="required_skills" placeholder="e.g. winterization" /></label>
      </div>
      <fieldset className="text-sm">
        <legend className="mb-1 font-medium">Properties</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {properties.map((p) => (
            <label key={p.id} className="flex items-center gap-2"><input type="checkbox" name="property_ids" value={p.id} /> {p.name}</label>
          ))}
        </div>
      </fieldset>
      <label className="block text-sm">Notes<textarea name="notes" rows={3} className="w-full rounded-brand border border-line bg-card px-3 py-2 text-[15px] font-normal focus:border-accent focus:outline-none" /></label>
      <Button type="submit" disabled={pending}>Create</Button>
      {state.status === "error" ? <p role="alert" className="text-sm text-danger">{state.message}</p> : null}
      {state.status === "ok" ? <p role="status" className="text-sm font-semibold text-good">{state.message}</p> : null}
    </form>
  );
}
