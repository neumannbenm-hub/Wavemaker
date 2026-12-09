"use client";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Button, Input } from "@/components/ui";
import { sendMagicLink, type LoginState } from "./actions";

export function LoginForm() {
  const t = useTranslations("login");
  const [state, action, pending] = useActionState<LoginState, FormData>(sendMagicLink, { status: "idle" });
  if (state.status === "sent") {
    return <p role="status" className="rounded-brand bg-good-soft p-4 text-sm font-semibold text-good" data-testid="login-sent">{t("sent")}</p>;
  }
  return (
    <form action={action} className="space-y-3">
      <label className="block text-sm font-semibold" htmlFor="email">{t("email")}</label>
      <Input id="email" name="email" type="email" autoComplete="email" required inputMode="email" />
      {state.status === "error" ? <p className="text-sm text-danger">{state.message}</p> : null}
      <Button type="submit" size="lg" disabled={pending} className="w-full">{t("send")}</Button>
    </form>
  );
}
