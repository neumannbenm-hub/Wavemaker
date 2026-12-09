import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AuthFrame } from "@/components/auth-frame";
import { getAccess } from "@/lib/access";
import { MfaForm } from "./mfa-form";

export default async function MfaPage() {
  const access = await getAccess();
  if (!access) redirect("/login");
  if (!access.mfa_required || access.mfa_ok) redirect("/");
  const t = await getTranslations("mfa");
  return (
    <AuthFrame title={t("title")}>
      <MfaForm />
    </AuthFrame>
  );
}
