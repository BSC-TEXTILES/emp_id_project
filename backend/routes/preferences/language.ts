import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "../../lib/db";
import { handler, json, parseJson } from "../../lib/http";
import { getSessionUser } from "../../lib/auth";
import { LOCALE_COOKIE, LOCALES } from "../../lib/i18n/config";

const schema = z.object({ locale: z.enum(LOCALES) });

/**
 * Persists the interface language in a first-party cookie and, when the user is
 * signed in, on the user profile so it follows them to another device.
 */
export const PATCH = handler(async (req: NextRequest) => {
  const body = await parseJson(req);
  const { locale } = schema.parse(body);

  const store = await cookies();
  store.set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
  });

  const user = await getSessionUser();
  if (user) {
    await prisma.user.update({ where: { id: user.id }, data: { language: locale } }).catch(() => undefined);
  }

  return json({ locale });
});
