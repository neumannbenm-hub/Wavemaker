import { getRequestConfig } from "next-intl/server";
import { cookies } from "next/headers";

export const LOCALES = ["en", "es"] as const;
export type Locale = (typeof LOCALES)[number];

/** Language comes from the person's preference (stored in a cookie at sign-in). */
export default getRequestConfig(async () => {
  const store = await cookies();
  const fromCookie = store.get("locale")?.value;
  const locale: Locale = LOCALES.includes(fromCookie as Locale) ? (fromCookie as Locale) : "en";
  return { locale, messages: (await import(`../../messages/${locale}.json`)).default };
});
