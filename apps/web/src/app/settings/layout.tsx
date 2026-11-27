import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { requireOwner } from "@/lib/access";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const access = await requireOwner();
  return (
    <AppShell access={access}>
      <h1 className="mb-1 text-2xl font-semibold">Settings</h1>
      <p className="mb-4 text-sm text-[var(--muted)]">Owner only. Every change here is recorded in the audit log.</p>
      <nav className="mb-6 flex flex-wrap gap-4 text-sm">
        <Link href="/settings/integrations" className="underline">Integrations</Link>
        <Link href="/settings/flags" className="underline">Feature switches</Link>
        <Link href="/settings/notion-import" className="underline">Notion import</Link>
        <Link href="/settings/system" className="underline">System check</Link>
      </nav>
      {children}
    </AppShell>
  );
}
