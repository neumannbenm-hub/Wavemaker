"use client";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Button, Input } from "@/components/ui";
import { sendMagicLink, type LoginState } from "./actions";

export function LoginForm() {
  const t = useTranslations("login");
  const [state, action, pending] = useActionState<LoginState, FormData>(sendMagicLink, { status: "idle" });
  if (state.status === "sent") {
    return <p role="status" className="text-sm" data-testid="login-sent">{t("sent")}</p>;
  }
  return (
    <form action={action} className="space-y-3">
      <label className="block text-sm font-medium" htmlFor="email">{t("email")}</label>
      <Input id="email" name="email" type="email" autoComplete="email" required inputMode="email" />
      {state.status === "error" ? <p className="text-sm text-[var(--danger)]">{state.message}</p> : null}
      <Button type="submit" disabled={pending} className="w-full">{t("send")}</Button>
    </form>
  );
}
