import { getTranslations } from "next-intl/server";
import { AuthFrame } from "@/components/auth-frame";
import { Notice } from "@/components/ui";
import { isSupabaseConfigured } from "@/lib/public-env";
import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const t = await getTranslations("login");
  const { error } = await searchParams;
  return (
    <AuthFrame title={t("title")} subtitle={t("subtitle")}>
      {error ? <div className="mb-4"><Notice tone="bad" role="alert">{t("invalid")}</Notice></div> : null}
      {isSupabaseConfigured() ? <LoginForm /> : <p className="text-sm">{t("notConfigured")}</p>}
    </AuthFrame>
  );
}
