"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./icons";

export interface NavItem { href: string; label: string; icon: string; badge?: number; testId?: string }

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Sidebar link (desktop) and menu link (phone). */
export function SideLink({ item }: { item: NavItem }) {
  const active = isActive(usePathname(), item.href);
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined}
      className={`flex items-center gap-3 rounded-brand px-3 py-2 text-[15px] font-semibold transition ${active ? "bg-[var(--sidebar-active)] text-[var(--sidebar-fg)]" : "text-[var(--sidebar-muted)] hover:bg-white/5 hover:text-[var(--sidebar-fg)]"}`}>
      <Icon name={item.icon} />
      <span className="flex-1">{item.label}</span>
      {item.badge ? <span className="rounded-full bg-[var(--cream)] px-1.5 text-xs font-bold text-[var(--slate)]" data-testid={item.testId}>{item.badge}</span> : null}
    </Link>
  );
}

/** Bottom tab bar link (phone). */
export function TabLink({ item }: { item: NavItem }) {
  const active = isActive(usePathname(), item.href);
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined}
      className={`relative flex flex-1 flex-col items-center gap-0.5 pb-1 pt-2 text-[11px] font-semibold ${active ? "text-accent before:absolute before:inset-x-5 before:top-0 before:h-[3px] before:rounded-b before:bg-accent" : "text-muted/80"}`}>
      <Icon name={item.icon} className="size-6" />
      <span>{item.label}</span>
      {item.badge ? <span className="absolute right-[calc(50%-1.1rem)] top-1 rounded-full bg-danger px-1.5 text-[10px] font-bold leading-4 text-white">{item.badge}</span> : null}
    </Link>
  );
}
