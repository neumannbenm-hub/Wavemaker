import { Segmented } from "@/components/ui";

export function MaintenanceTabs({ active }: { active: "orders" | "equipment" | "schedules" }) {
  return (
    <Segmented label="Maintenance" items={[
      { href: "/maintenance", label: "Work orders", active: active === "orders" },
      { href: "/maintenance/equipment", label: "Equipment", active: active === "equipment" },
      { href: "/recurring?kind=maintenance", label: "Schedules", active: active === "schedules" },
    ]} />
  );
}
