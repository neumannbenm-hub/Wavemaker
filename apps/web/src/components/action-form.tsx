"use client";
import { startTransition, useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/ui";

export type FormState = { status: "idle" | "ok" | "error"; message?: string };

/**
 * A form that calls a server action and shows its result message.
 * On an error the person's entries are kept so they can fix and resend
 * (React would otherwise clear the form after every submit); on success it clears as before.
 */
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
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "ok") ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={formAction} className={`space-y-3 ${className}`} data-testid={testId}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant={variant} disabled={pending}>{pending ? "Saving…" : submitLabel}</Button>
        {state.status === "ok" ? <span role="status" className="text-sm text-good">{state.message}</span> : null}
        {state.status === "error" ? <span role="alert" className="text-sm text-danger">{state.message}</span> : null}
      </div>
    </form>
  );
}
