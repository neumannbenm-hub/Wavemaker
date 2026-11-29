/** Sign-in and two-step pages: brand panel on the left (computer), form card on the right. */
export function AuthFrame({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="hidden flex-col justify-between bg-[var(--sidebar)] p-12 text-[var(--sidebar-fg)] lg:flex">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/stamp-light.svg" alt="Book N' Gather Vacation Rentals" width={160} height={160} className="size-40" />
        <div>
          <p className="font-display text-4xl leading-tight">Every turnover, room and repair, in one place.</p>
          <p className="mt-4 max-w-md text-[var(--sidebar-muted)]">Schedules, property information, codes and decisions for the Book N&apos; Gather team.</p>
        </div>
        <p className="text-xs text-[var(--sidebar-muted)]">Invite-only. Ask your manager for access.</p>
      </div>
      <div className="flex flex-col items-center justify-center bg-[var(--cream)] px-4 py-12 dark:bg-[var(--bg)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/stamp-dark.svg" alt="Book N' Gather Vacation Rentals" width={112} height={112} className="mb-8 size-28 dark:hidden lg:hidden" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/stamp-light.svg" alt="" width={112} height={112} className="mb-8 hidden size-28 dark:block lg:!hidden" />
        <div className="w-full max-w-sm rounded-brand border border-line bg-card p-7 shadow-[var(--shadow)]">
          <h1 className="text-2xl">{title}</h1>
          {subtitle ? <p className="mb-5 mt-1 text-sm text-muted">{subtitle}</p> : <div className="mb-5" />}
          {children}
        </div>
      </div>
    </div>
  );
}
