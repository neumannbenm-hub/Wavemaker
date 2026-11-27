"use client";
import { useState, useTransition } from "react";
import { Badge, Button } from "@/components/ui";
import { revealAccessCode } from "../actions";

export interface CodeRow {
  id: string;
  kind: string;
  kindLabel: string;
  label: string;
  location: string;
  updatedAt: string;
}

/** Codes show as dots until revealed. Every reveal is logged in the database. */
export function AccessCodeList({ codes }: { codes: CodeRow[] }) {
  const [shown, setShown] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function reveal(id: string) {
    setError(null);
    start(async () => {
      const res = await revealAccessCode(id);
      if (!res.ok) return setError(res.message);
      setShown((s) => ({ ...s, [id]: res.code }));
      // Hide again after 60 seconds.
      setTimeout(() => setShown((s) => {
        const next = { ...s };
        delete next[id];
        return next;
      }), 60_000);
    });
  }

  return (
    <div>
      <ul className="divide-y divide-[var(--border)]" data-testid="access-codes">
        {codes.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div>
              <p className="font-medium">{c.label} <Badge>{c.kindLabel}</Badge></p>
              {c.location ? <p className="text-sm text-[var(--muted)]">{c.location}</p> : null}
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-lg tracking-widest" data-testid={`code-value-${c.label}`}>
                {shown[c.id] ?? "••••••"}
              </span>
              {shown[c.id] ? (
                <Button variant="secondary" onClick={() => setShown((s) => { const n = { ...s }; delete n[c.id]; return n; })}>Hide</Button>
              ) : (
                <Button variant="secondary" disabled={pending} onClick={() => reveal(c.id)}>Reveal</Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {error ? <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{error}</p> : null}
      <p className="mt-2 text-xs text-[var(--muted)]">Every reveal is recorded. Codes hide again after a minute.</p>
    </div>
  );
}
