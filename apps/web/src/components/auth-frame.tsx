import { Wordmark } from "./shell/icons";

/** Sign-in and two-step pages: brand panel on the left (computer), form card on the right. */
export function AuthFrame({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="hidden flex-col justify-between bg-[var(--sidebar)] p-12 text-[var(--sidebar-fg)] lg:flex">
        <Wordmark />
        <div>
          <p className="font-display text-4xl leading-tight">Every turnover, room and repair, in one place.</p>
          <p className="mt-4 max-w-md text-[var(--sidebar-muted)]">Schedules, property information, codes and decisions for the Book N&apos; Gather team.</p>
        </div>
        <p className="text-xs text-[var(--sidebar-muted)]">Invite-only. Ask your manager for access.</p>
      </div>
      <div className="flex flex-col items-center justify-center bg-[var(--cream)] px-4 py-12 dark:bg-[var(--bg)]">
        <div className="mb-8 text-[var(--slate)] dark:text-[var(--fg)] lg:hidden"><Wordmark /></div>
        <div className="w-full max-w-sm rounded-brand border border-line bg-card p-7 shadow-[var(--shadow)]">
          <h1 className="text-2xl">{title}</h1>
          {subtitle ? <p className="mb-5 mt-1 text-sm text-muted">{subtitle}</p> : <div className="mb-5" />}
          {children}
        </div>
      </div>
    </div>
  );
}
