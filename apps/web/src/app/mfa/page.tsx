import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { getAccess } from "@/lib/access";
import { MfaForm } from "./mfa-form";

export default async function MfaPage() {
  const access = await getAccess();
  if (!access) redirect("/login");
  if (!access.mfa_required || access.mfa_ok) redirect("/");
  const t = await getTranslations("mfa");
  return (
    <div className="mx-auto mt-16 max-w-sm px-4">
      <Card>
        <h1 className="mb-3 text-xl font-semibold">{t("title")}</h1>
        <MfaForm />
      </Card>
    </div>
  );
}
