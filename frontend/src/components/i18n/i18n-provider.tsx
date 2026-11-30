"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LOCALE_COOKIE, LOCALES, isLocale, type Locale } from "@/lib/i18n/config";

type I18nContextValue = {
  locale: Locale;
  messages: Record<Locale, Record<string, string>>;
  t: (key: string, vars?: Record<string, string | number>) => string;
  setLocale: (locale: Locale) => Promise<void>;
  switching: boolean;
};

const I18nContext = createContext<I18nContextValue | null>(null);

function interpolate(value: string, vars?: Record<string, string | number>) {
  if (!vars) return value;
  return value.replace(/\{(\w+)\}/g, (match, name: string) =>
    vars[name] !== undefined ? String(vars[name]) : match,
  );
}

/**
 * Instant, logout-free language switching.
 *
 * The selected locale is written to a first-party cookie (read by the server on
 * the next request), to `document.documentElement.lang`, and — when the visitor
 * is signed in — to the user's profile so it follows them between devices.
 */
export function I18nProvider({
  locale: initialLocale,
  messages,
  children,
}: {
  locale: Locale;
  messages: Record<Locale, Record<string, string>>;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    setLocaleState(initialLocale);
  }, [initialLocale]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback(
    async (next: Locale) => {
      if (!isLocale(next) || next === locale) return;
      setSwitching(true);
      try {
        document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
        setLocaleState(next);
        await fetch("/api/preferences/language", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
          body: JSON.stringify({ locale: next }),
        }).catch(() => undefined);
        router.refresh();
        toast.success((messages[next] ?? messages.en)["language.switched"] ?? "Language updated");
      } finally {
        setSwitching(false);
      }
    },
    [locale, messages, router],
  );

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const dictionary = messages[locale] ?? messages.en;
      const value = dictionary[key] ?? messages.en[key] ?? key;
      return interpolate(value, vars);
    },
    [locale, messages],
  );

  const value = useMemo<I18nContextValue>(
    () => ({ locale, messages, t, setLocale, switching }),
    [locale, messages, t, setLocale, switching],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used inside I18nProvider");
  }
  return context;
}

export { LOCALES };
