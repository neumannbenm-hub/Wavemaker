import { getTranslations } from "next-intl/server";
import { AuthFrame } from "@/components/auth-frame";
import { InviteSession } from "./invite-session";

/** Lands here from an emailed invitation (see /auth/confirm). */
export default async function InvitePage() {
  const t = await getTranslations("login");
  return (
    <AuthFrame title={t("title")} subtitle={t("inviteSubtitle")}>
      <InviteSession />
    </AuthFrame>
  );
}
