import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "../../lib/db";
import { handler, json, parseJson, requireApiUser, HttpError } from "../../lib/http";
import { en } from "../../lib/i18n/dictionary";
import { TranslateError, translateConfigured, translateTexts } from "../../lib/google/translate";

const schema = z.object({
  locale: z.enum(["kn"]).default("kn"),
  overwrite: z.boolean().default(false),
});

/**
 * Generates missing Kannada translations with Google Cloud Translation and
 * caches them in the `translations` table. Generated rows are marked
 * unreviewed; a reviewer can approve or edit each one through /api/translations.
 */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("settings.manage");
  const { locale, overwrite } = schema.parse(await parseJson(req).catch(() => ({})));

  if (!translateConfigured()) {
    throw new HttpError(503, "Google Cloud Translation is not configured. Set GOOGLE_TRANSLATE_API_KEY.");
  }

  const existing = await prisma.translation.findMany({
    where: { locale },
    select: { key: true, reviewed: true },
  });
  const existingKeys = new Set(existing.map((row) => row.key));
  const keys = Object.keys(en).filter((key) => overwrite || !existingKeys.has(key));
  if (!keys.length) {
    return json({ locale, translated: 0, skipped: Object.keys(en).length, message: "All keys are already translated." });
  }

  let translated: string[];
  try {
    translated = await translateTexts(keys.map((key) => en[key as keyof typeof en]), locale);
  } catch (error) {
    if (error instanceof TranslateError) throw new HttpError(error.status, error.message);
    throw error;
  }

  await prisma.$transaction(
    keys.map((key, index) =>
      prisma.translation.upsert({
        where: { locale_key: { locale, key } },
        update: { value: translated[index], source: "google", reviewed: false, updatedById: user.id },
        create: {
          locale,
          key,
          value: translated[index],
          source: "google",
          reviewed: false,
          updatedById: user.id,
        },
      }),
    ),
  );

  return json({
    locale,
    translated: keys.length,
    skipped: Object.keys(en).length - keys.length,
    reviewRequired: true,
  });
});
