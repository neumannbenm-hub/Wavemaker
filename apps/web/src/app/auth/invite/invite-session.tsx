"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Notice } from "@/components/ui";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

/** Saves the session from an invitation link (after the "#") and finishes signing in. */
export function InviteSession() {
  const t = useTranslations("login");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    finishSignIn().then((ok) => {
      if (ok) window.location.replace("/auth/confirm?session=1");
      else setFailed(true);
    });
  }, []);
  if (failed) {
    return (
      <div className="space-y-3" data-testid="invite-failed">
        <Notice tone="bad" role="alert">{t("invalid")}</Notice>
        <a className="link text-sm font-semibold" href="/login">{t("send")}</a>
      </div>
    );
  }
  return <p className="text-sm text-muted" role="status">{t("signingIn")}</p>;
}

async function finishSignIn(): Promise<boolean> {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const access_token = hash.get("access_token");
  const refresh_token = hash.get("refresh_token");
  // Clear the tokens from the address bar and history straight away.
  window.history.replaceState(null, "", window.location.pathname);
  if (!access_token || !refresh_token) return false;
  const { error } = await createSupabaseBrowserClient().auth.setSession({ access_token, refresh_token });
  return !error;
}
