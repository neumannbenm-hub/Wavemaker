"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Underlined tabs for sub-pages (e.g. Settings). */
export function TabNav({ items, label, exact = [] }: { items: { href: string; label: string }[]; label: string; exact?: string[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b border-line">
      {items.map((it) => {
        const active = pathname === it.href || (!exact.includes(it.href) && pathname.startsWith(`${it.href}/`));
        return (
          <Link key={it.href} href={it.href} aria-current={active ? "page" : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold ${active ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"}`}>
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
