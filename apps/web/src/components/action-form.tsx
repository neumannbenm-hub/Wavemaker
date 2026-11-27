"use client";
import { useActionState } from "react";
import { Button } from "@/components/ui";

export type FormState = { status: "idle" | "ok" | "error"; message?: string };

/** A form that calls a server action and shows its result message. */
export function ActionForm({
  action,
  children,
  submitLabel = "Save",
  className = "",
  testId,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  children: React.ReactNode;
  submitLabel?: string;
  className?: string;
  testId?: string;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, { status: "idle" });
  return (
    <form action={formAction} className={`space-y-3 ${className}`} data-testid={testId}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : submitLabel}</Button>
        {state.status === "ok" ? <span role="status" className="text-sm text-green-700 dark:text-green-400">{state.message}</span> : null}
        {state.status === "error" ? <span role="alert" className="text-sm text-[var(--danger)]">{state.message}</span> : null}
      </div>
    </form>
  );
}
