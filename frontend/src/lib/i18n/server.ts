import { cookies } from "next/headers";
import { cache } from "react";
import { prisma } from "@bsc/backend/lib/db";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from "./config";
import { en, kn, type MessageKey } from "./dictionary";

export const getLocale = cache(async (): Promise<Locale> => {
  const store = await cookies();
  const value = store.get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
});

/** Static dictionary merged with reviewed/cached overrides from the database. */
export const getDictionary = cache(async (locale: Locale): Promise<Record<string, string>> => {
  const base: Record<string, string> = locale === "kn" ? { ...kn } : { ...en };
  try {
    const rows = await prisma.translation.findMany({ where: { locale }, select: { key: true, value: true } });
    for (const row of rows) base[row.key] = row.value;
  } catch {
    // Translation table may not exist before migrations; static values still work.
  }
  return base;
});

export const getMessages = cache(async (): Promise<Record<Locale, Record<string, string>>> => ({
  en: await getDictionary("en"),
  kn: await getDictionary("kn"),
}));

export type Translator = (key: MessageKey | string, vars?: Record<string, string | number>) => string;

export async function getI18n(): Promise<{ locale: Locale; messages: Record<Locale, Record<string, string>>; t: Translator }> {
  const locale = await getLocale();
  const messages = await getMessages();
  const t: Translator = (key, vars) => {
    const dictionary = messages[locale] ?? messages.en;
    const value = dictionary[key] ?? messages.en[key] ?? key;
    if (!vars) return value;
    return value.replace(/\{(\w+)\}/g, (match, name: string) =>
      vars[name] !== undefined ? String(vars[name]) : match,
    );
  };
  return { locale, messages, t };
}
