import { AppShell } from "@/components/app-shell";
import { TabNav } from "@/components/tab-nav";
import { PageHeader } from "@/components/ui";
import { requireOwner } from "@/lib/access";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const access = await requireOwner();
  return (
    <AppShell access={access}>
      <PageHeader title="Settings" description="Owner only. Every change here is recorded in the audit log." />
      <TabNav label="Settings" items={[
        { href: "/settings/integrations", label: "Integrations" },
        { href: "/settings/categories", label: "Work categories" },
        { href: "/settings/flags", label: "Feature switches" },
        { href: "/settings/notion-import", label: "Notion import" },
        { href: "/settings/system", label: "System check" },
      ]} />
      {children}
    </AppShell>
  );
}
