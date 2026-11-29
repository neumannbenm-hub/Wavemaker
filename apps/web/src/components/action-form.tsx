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
  variant = "primary",
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  children?: React.ReactNode;
  submitLabel?: string;
  className?: string;
  testId?: string;
  variant?: "primary" | "secondary";
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, { status: "idle" });
  return (
    <form action={formAction} className={`space-y-3 ${className}`} data-testid={testId}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant={variant} disabled={pending}>{pending ? "Saving…" : submitLabel}</Button>
        {state.status === "ok" ? <span role="status" className="text-sm text-good">{state.message}</span> : null}
        {state.status === "error" ? <span role="alert" className="text-sm text-danger">{state.message}</span> : null}
      </div>
    </form>
  );
}
