import { AppShell } from "@/components/app-shell";
import { TabNav } from "@/components/tab-nav";
import { requireManager } from "@/lib/access";

export default async function WorkforceLayout({ children }: { children: React.ReactNode }) {
  const access = await requireManager();
  const tabs = [
    { href: "/workforce", label: "Coverage" },
    ...(access.is_owner ? [
      { href: "/workforce/costs", label: "Labor cost" },
      { href: "/workforce/payroll", label: "Payroll" },
      { href: "/workforce/pay-rates", label: "Pay rates" },
    ] : []),
    { href: "/workforce/timeclock", label: "Time clock" },
    { href: "/workforce/standards", label: "Standards" },
    { href: "/workforce/hiring", label: "Hiring needs" },
  ];
  return (
    <AppShell access={access}>
      <TabNav label="Workforce" items={tabs} exact={["/workforce"]} />
      {children}
    </AppShell>
  );
}
