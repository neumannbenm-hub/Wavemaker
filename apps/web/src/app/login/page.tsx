import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { isSupabaseConfigured } from "@/lib/public-env";
import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const t = await getTranslations("login");
  const { error } = await searchParams;
  return (
    <div className="mx-auto mt-16 max-w-sm px-4">
      <Card>
        <h1 className="mb-1 text-xl font-semibold">{t("title")}</h1>
        <p className="mb-4 text-sm text-[var(--muted)]">{t("subtitle")}</p>
        {error ? <p className="mb-3 text-sm text-[var(--danger)]">{t("invalid")}</p> : null}
        {isSupabaseConfigured() ? <LoginForm /> : <p className="text-sm">{t("notConfigured")}</p>}
      </Card>
    </div>
  );
}
