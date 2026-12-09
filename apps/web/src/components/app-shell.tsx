import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { Access } from "@/lib/access";
import { setLanguage } from "@/app/actions";
import { Icon, Wordmark } from "./shell/icons";
import { SideLink, TabLink, type NavItem } from "./shell/nav-link";

const FIELD_ROLES = ["cleaner", "maintenance", "contractor", "hotel_staff", "hk_lead"];

/**
 * The frame around every signed-in page.
 * Computer: slate sidebar on the left. Phone: top bar with a menu, and a tab bar at the bottom.
 */
export async function AppShell({ access, children, attentionCount }: { access: Access; children: React.ReactNode; attentionCount?: number }) {
  const t = await getTranslations("app");
  const isField = access.memberships.some((m) => FIELD_ROLES.includes(m.role));
  const isManager = access.is_owner || access.memberships.some((m) => ["gm", "hk_lead"].includes(m.role));
  const canMaint = isManager || access.memberships.some((m) => m.role === "maintenance");

  const home: NavItem = { href: "/", label: t("home"), icon: "home", badge: attentionCount || undefined };
  const myDay: NavItem = { href: "/field", label: t("myDay"), icon: "day" };
  const schedule: NavItem = { href: "/schedule", label: t("schedule"), icon: "schedule" };
  const properties: NavItem = { href: "/properties", label: t("properties"), icon: "properties" };
  const people: NavItem = { href: "/people", label: t("people"), icon: "people" };
  const workforce: NavItem = { href: "/workforce", label: t("workforce"), icon: "workforce" };
  const tickets: NavItem = { href: "/tickets", label: t("tickets"), icon: "tickets" };
  const hotels: NavItem = { href: "/hotels", label: t("hotels"), icon: "hotels" };
  const hotelRole = access.is_owner || access.memberships.some((m) => m.role === "hotel_staff" || m.role === "gm");
  const supplies: NavItem = { href: "/supplies", label: t("supplies"), icon: "supplies" };
  const claims: NavItem = { href: "/claims", label: t("claims"), icon: "claims" };
  const maintenance: NavItem = { href: "/maintenance", label: t("maintenance"), icon: "maintenance" };
  const recurring: NavItem = { href: "/recurring", label: t("recurring"), icon: "schedule" };
  const vendors: NavItem = { href: "/vendors", label: t("vendors"), icon: "vendors" };
  const me: NavItem = { href: "/me", label: t("me"), icon: "me" };
  const settings: NavItem = { href: "/settings", label: t("settings"), icon: "settings" };
  const audit: NavItem = { href: "/audit", label: t("audit"), icon: "audit" };

  const hotelStaff = !access.is_owner && access.memberships.some((m) => m.role === "hotel_staff");
  const myRooms: NavItem = { href: "/field/rooms", label: t("myRooms"), icon: "day" };
  const main = [home, ...(hotelStaff ? [myRooms] : []), ...(isField && !hotelStaff ? [myDay] : []), schedule, ...(hotelRole ? [hotels] : []), properties, tickets, ...(canMaint ? [maintenance, recurring] : []), supplies, ...(isManager ? [claims, vendors, people, workforce] : [])];
  const admin = access.is_owner ? [settings, audit] : [];
  const tabs = [home, hotelStaff ? myRooms : isField ? myDay : schedule, hotelStaff ? hotels : isField ? schedule : null, properties, me].filter((t): t is NavItem => Boolean(t)).slice(0, 5);

  const languageForm = (id: string) => (
    <form action={setLanguage} className="flex items-center gap-2">
      <label className="sr-only" htmlFor={id}>{t("language")}</label>
      <select id={id} name="language" defaultValue={access.language}
        className="min-h-9 flex-1 rounded-brand border border-white/15 bg-transparent px-2 text-sm text-[var(--sidebar-fg)] [&>option]:text-black">
        <option value="en">English</option>
        <option value="es">Español</option>
      </select>
      <button type="submit" className="min-h-9 rounded-brand border border-white/15 px-3 text-sm font-semibold text-[var(--sidebar-fg)] hover:bg-white/5">OK</button>
    </form>
  );
  const signOut = (
    <form action="/auth/signout" method="post">
      <button type="submit" className="flex w-full items-center gap-3 rounded-brand px-3 py-2 text-[15px] font-semibold text-[var(--sidebar-muted)] hover:bg-white/5 hover:text-[var(--sidebar-fg)]">
        <Icon name="signout" /> {t("signOut")}
      </button>
    </form>
  );
  const navBlock = (
    <>
      <nav aria-label="Main" className="space-y-1">{main.map((i) => <SideLink key={i.href} item={{ ...i, testId: i.href === "/" ? "attention-count" : undefined }} />)}</nav>
      {admin.length ? (
        <div className="mt-6">
          <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--sidebar-muted)]">Owner</p>
          <nav aria-label="Owner" className="space-y-1">{admin.map((i) => <SideLink key={i.href} item={i} />)}</nav>
        </div>
      ) : null}
    </>
  );
  const accountBlock = (id: string) => (
    <div className="space-y-2 border-t border-white/10 pt-4">
      <SideLink item={me} />
      <p className="truncate px-3 text-xs text-[var(--sidebar-muted)]">{access.full_name}</p>
      <div className="px-3">{languageForm(id)}</div>
      {signOut}
    </div>
  );

  return (
    <div className="min-h-screen">
      {/* Computer: sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-[var(--sidebar)] px-3 py-5 text-[var(--sidebar-fg)] lg:flex">
        <Link href="/" className="mb-8 px-3 text-[var(--sidebar-fg)]"><Wordmark /></Link>
        <div className="flex-1 overflow-y-auto">{navBlock}</div>
        {accountBlock("lang")}
      </aside>

      {/* Phone: top bar with a full menu */}
      <header className="sticky top-0 z-30 flex items-center justify-between bg-[var(--sidebar)] px-4 py-3 text-[var(--sidebar-fg)] lg:hidden">
        <Link href="/"><Wordmark compact /></Link>
        <details className="group relative">
          <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-brand px-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            <Icon name="menu" className="size-6" /><span className="sr-only">Menu</span>
          </summary>
          <div className="absolute right-0 top-12 w-72 rounded-brand bg-[var(--sidebar)] p-3 shadow-xl ring-1 ring-white/10">
            {navBlock}
            <div className="mt-4">{accountBlock("lang-m")}</div>
          </div>
        </details>
      </header>

      <div className="lg:pl-64">
        <main className="pb-tabbar mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">{children}</main>
      </div>

      {/* Phone: bottom tabs */}
      <nav aria-label="Tabs" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        {tabs.map((i) => <TabLink key={i.href} item={i} />)}
      </nav>
    </div>
  );
}
