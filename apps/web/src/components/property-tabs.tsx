import { TabNav } from "./tab-nav";

/** Sub-pages of one property. */
export function PropertyTabs({ id, manager }: { id: string; manager: boolean }) {
  return (
    <TabNav label="Property" exact={[`/properties/${id}`]} items={[
      { href: `/properties/${id}`, label: "Information" },
      { href: `/properties/${id}/tickets`, label: "Tickets" },
      { href: `/properties/${id}/supplies`, label: "Supplies" },
      ...(manager ? [{ href: `/properties/${id}/claims`, label: "Claims" }] : []),
    ]} />
  );
}
