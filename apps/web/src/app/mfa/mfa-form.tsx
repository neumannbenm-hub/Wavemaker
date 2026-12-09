"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Input } from "@/components/ui";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

/** Enroll an authenticator app (first time) or verify a code (every sign-in). */
export function MfaForm() {
  const t = useTranslations("mfa");
  const router = useRouter();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    (async () => {
      const { data } = await supabase.auth.mfa.listFactors();
      const verified = data?.totp?.find((f) => f.status === "verified");
      if (verified) {
        setFactorId(verified.id);
        return;
      }
      // Clean up half-finished enrollments, then start a new one.
      for (const f of data?.all ?? []) if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data: enrolled } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Authenticator ${Date.now()}` });
      if (enrolled) {
        setFactorId(enrolled.id);
        setQr(enrolled.totp.qr_code);
        setSecret(enrolled.totp.secret);
      }
    })();
  }, []);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true);
    setError(false);
    const supabase = createSupabaseBrowserClient();
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (err) return setError(true);
    router.replace("/");
    router.refresh();
  }

  return (
    <form onSubmit={verify} className="space-y-3">
      <p className="text-sm text-muted">{qr ? t("enrollIntro") : t("verifyIntro")}</p>
      {qr ? (
        <div className="space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="Authenticator QR code" className="mx-auto h-44 w-44 rounded bg-white p-2" />
          {secret ? <p className="break-all text-center font-mono text-xs" data-testid="totp-secret">{secret}</p> : null}
        </div>
      ) : null}
      <label className="block text-sm font-semibold" htmlFor="code">{t("code")}</label>
      <Input id="code" className="text-center font-mono text-xl tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} required />
      {error ? <p className="text-sm text-danger">{t("error")}</p> : null}
      <Button type="submit" size="lg" disabled={busy || !factorId} className="w-full">{t("verify")}</Button>
    </form>
  );
}
