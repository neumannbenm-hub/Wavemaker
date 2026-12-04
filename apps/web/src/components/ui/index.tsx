import Link from "next/link";
import type {
  AnchorHTMLAttributes, ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes,
} from "react";

/*
 * Book N' Gather UI kit. Every screen builds from these pieces, and every
 * color comes from the tokens in globals.css.
 */

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Card({ title, description, action, children, className = "", padded = true, tone = "default", testId }: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
  tone?: "default" | "cream" | "warn" | "danger";
  testId?: string;
}) {
  const tones = {
    default: "border-line bg-card",
    cream: "border-transparent bg-cream/70 dark:bg-subtle",
    warn: "border-warn/40 bg-warn-soft",
    danger: "border-danger/40 bg-danger-soft",
  };
  return (
    <section data-testid={testId} className={cx("rounded-brand border shadow-[var(--shadow)]", tones[tone], padded && "p-5", className)}>
      {title || action ? (
        <header className={cx("mb-3 flex flex-wrap items-start justify-between gap-2", !padded && "px-5 pt-5")}>
          <div>
            {title ? <h2 className="text-lg leading-tight">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-sm text-muted">{description}</p> : null}
          </div>
          {action}
        </header>
      ) : null}
      {children}
    </section>
  );
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-accent-fg hover:opacity-90 shadow-[var(--shadow)]",
  secondary: "border border-line bg-card text-fg hover:bg-subtle",
  ghost: "text-accent hover:bg-accent-soft",
  danger: "bg-danger text-white hover:opacity-90 dark:text-[#26323e]",
};
const SIZES: Record<Size, string> = {
  sm: "min-h-8 px-3 text-[13px]",
  md: "min-h-10 px-4 text-sm",
  lg: "min-h-12 px-5 text-base",
};
const buttonBase = "inline-flex items-center justify-center gap-2 rounded-brand font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";

export function Button({ variant = "primary", size = "md", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return <button {...props} className={cx(buttonBase, VARIANTS[variant], SIZES[size], className)} />;
}

/** A link that looks like a button. */
export function LinkButton({ href, variant = "primary", size = "md", className = "", children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string; variant?: Variant; size?: Size;
}) {
  return <Link href={href} {...props} className={cx(buttonBase, VARIANTS[variant], SIZES[size], className)}>{children}</Link>;
}

const fieldCore = "font-normal rounded-brand border border-line bg-card px-3 text-[15px] text-fg placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20";
const fieldBase = `w-full ${fieldCore}`;

export function Input({ className = "", ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(fieldBase, "min-h-10", className)} />;
}

export function Select({ className = "", ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(fieldCore, "min-h-10 max-w-full pr-8", className)} />;
}

export function Textarea({ className = "", ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(fieldBase, "py-2", className)} />;
}

/** A label with its control and an optional hint underneath. */
export function Field({ label, hint, children, className = "" }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block text-sm", className)}>
      <span className="mb-1 block font-semibold text-fg">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export type Tone = "neutral" | "good" | "warn" | "bad" | "info" | "violet" | "brand";
const TONES: Record<Tone, string> = {
  neutral: "bg-subtle text-muted ring-line",
  good: "bg-good-soft text-good ring-good/20",
  warn: "bg-warn-soft text-warn ring-warn/25",
  bad: "bg-danger-soft text-danger ring-danger/25",
  info: "bg-info-soft text-info ring-info/20",
  violet: "bg-violet-soft text-violet ring-violet/20",
  brand: "bg-accent text-accent-fg ring-transparent",
};

export function Badge({ children, tone = "neutral", className = "" }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset", TONES[tone], className)}>{children}</span>;
}

/** Job status → badge tone, shared by every screen that shows a job. */
export const STATUS_TONE: Record<string, Tone> = {
  unassigned: "warn",
  scheduled: "info",
  accepted: "info",
  in_progress: "violet",
  completed: "good",
  needs_attention: "bad",
  cancelled: "neutral",
};
export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={STATUS_TONE[status] ?? "neutral"}>{status.replaceAll("_", " ")}</Badge>;
}

/** Page title block: optional back link, eyebrow, title, description and actions. */
export function PageHeader({ title, eyebrow, description, actions, back, children, testId }: {
  title: ReactNode;
  eyebrow?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
  children?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="mb-6">
      {back ? (
        <Link href={back.href} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline">
          <span aria-hidden>←</span> {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {eyebrow ? <p className="mb-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted">{eyebrow}</p> : null}
          <h1 className="text-[1.75rem] leading-tight sm:text-3xl" data-testid={testId}>{title}</h1>
          {description ? <p className="mt-1 text-[15px] text-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children ? <div className="mt-3">{children}</div> : null}
    </div>
  );
}

/** A big number with a label, for dashboards. */
export function StatTile({ label, value, href, tone = "default", hint, testId }: {
  label: ReactNode; value: ReactNode; href?: string; tone?: "default" | "warn" | "bad" | "good"; hint?: ReactNode; testId?: string;
}) {
  const tones = { default: "text-fg", warn: "text-warn", bad: "text-danger", good: "text-good" };
  const body = (
    <>
      <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted">{label}</p>
      <p className={cx("mt-1 font-display text-3xl leading-none", tones[tone])} data-testid={testId}>{value}</p>
      {hint ? <div className="mt-1.5 text-xs text-muted">{hint}</div> : null}
    </>
  );
  const cls = "block rounded-brand border border-line bg-card p-4 shadow-[var(--shadow)]";
  return href ? <Link href={href} className={cx(cls, "transition hover:border-accent/50")}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function EmptyState({ title, children, action, testId }: { title: ReactNode; children?: ReactNode; action?: ReactNode; testId?: string }) {
  return (
    <div className="rounded-brand border border-dashed border-line px-4 py-6 text-center" data-testid={testId}>
      <p className="font-display text-base">{title}</p>
      {children ? <p className="mt-1 text-sm text-muted">{children}</p> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

/** Label/value rows. */
export function DataList({ items, testId, className = "" }: { items: { label: ReactNode; value: ReactNode }[]; testId?: string; className?: string }) {
  return (
    <dl className={cx("divide-y divide-line text-sm", className)} data-testid={testId}>
      {items.map((it, i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 py-2">
          <dt className="text-muted">{it.label}</dt>
          <dd className="text-right font-semibold">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Segmented links (Day / Week / List and similar). */
export function Segmented({ items, label }: { items: { href: string; label: string; active: boolean }[]; label: string }) {
  return (
    <nav aria-label={label} className="inline-flex rounded-brand border border-line bg-card p-0.5 text-sm">
      {items.map((it) => (
        <Link key={it.href + it.label} href={it.href} aria-current={it.active ? "page" : undefined}
          className={cx("rounded-[7px] px-3 py-1.5 font-semibold", it.active ? "bg-accent text-accent-fg" : "text-muted hover:text-fg")}>
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

export function Notice({ tone = "good", children, role = "status" }: { tone?: "good" | "warn" | "bad" | "info"; children: ReactNode; role?: string }) {
  const tones = { good: "bg-good-soft text-good", warn: "bg-warn-soft text-warn", bad: "bg-danger-soft text-danger", info: "bg-info-soft text-info" };
  return <p role={role} className={cx("rounded-brand px-4 py-3 text-sm font-semibold", tones[tone])}>{children}</p>;
}

export { cx };
