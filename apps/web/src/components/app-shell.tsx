import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { Access } from "@/lib/access";
import { setLanguage } from "@/app/actions";

export async function AppShell({ access, children, attentionCount }: { access: Access; children: React.ReactNode; attentionCount?: number }) {
  const t = await getTranslations("app");
  return (
    <div className="mx-auto max-w-5xl px-4 pb-16">
      <header className="flex flex-wrap items-center justify-between gap-3 py-4">
        <Link href="/" className="font-semibold">{t("name")}</Link>
        <nav className="flex flex-wrap items-center gap-4 text-sm">
          <Link href="/" className="flex items-center gap-1">{t("home")}{attentionCount ? <span className="rounded-full bg-red-600 px-1.5 text-xs text-white" data-testid="attention-count">{attentionCount}</span> : null}</Link>
          <Link href="/properties">{t("properties")}</Link>
          {access.memberships.some((m) => ["cleaner", "maintenance", "contractor", "hotel_staff", "hk_lead"].includes(m.role)) ? <Link href="/field">{t("myDay")}</Link> : null}
          <Link href="/schedule">{t("schedule")}</Link>
          {access.is_owner || access.memberships.some((m) => ["gm", "hk_lead"].includes(m.role)) ? <Link href="/people">{t("people")}</Link> : null}
          <Link href="/me">{t("me")}</Link>
          {access.is_owner ? <Link href="/settings">{t("settings")}</Link> : null}
          {access.is_owner ? <Link href="/audit">{t("audit")}</Link> : null}
          <form action={setLanguage} className="flex items-center gap-1">
            <label className="sr-only" htmlFor="lang">{t("language")}</label>
            <select id="lang" name="language" defaultValue={access.language} className="rounded border border-[var(--border)] bg-transparent px-1 py-1">
              <option value="en">English</option>
              <option value="es">Español</option>
            </select>
            <button type="submit" className="text-xs underline">OK</button>
          </form>
          <form action="/auth/signout" method="post">
            <button type="submit" className="underline">{t("signOut")}</button>
          </form>
        </nav>
      </header>
      <main>{children}</main>
    </div>
  );
}
