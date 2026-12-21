import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { DEFAULT_LOCALE, LOCALE_COOKIE, type Locale, isLocale } from "./config";

/**
 * Locale resolution without URL prefixes (keeps /, /f/[slug], /api/* routes unchanged):
 * 1. "locale" cookie (set by the language switcher)
 * 2. first language of the Accept-Language header
 * 3. default locale
 */
async function resolveLocale(): Promise<Locale> {
  if (process.env.STATIC_EXPORT === "1") {
    return DEFAULT_LOCALE;
  }
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;

  const accept = (await headers()).get("accept-language") ?? "";
  const primary = accept.split(",")[0]?.trim().slice(0, 2).toLowerCase();
  return isLocale(primary) ? primary : DEFAULT_LOCALE;
}

export default getRequestConfig(async () => {
  const locale = await resolveLocale();
  return {
    locale,
    timeZone: "UTC", // no dates are rendered; avoids next-intl ENVIRONMENT_FALLBACK warnings
    messages: (await import(`../messages/${locale}.json`)).default,
  };
});
