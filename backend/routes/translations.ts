import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "../lib/db";
import { handler, json, parseJson, requireApiUser, HttpError } from "../lib/http";
import { en } from "../lib/i18n/dictionary";
import { LOCALES } from "../lib/i18n/config";

const localeSchema = z.enum(LOCALES);

const upsertSchema = z.object({
  locale: localeSchema,
  key: z.string().trim().min(1).max(160),
  value: z.string().trim().min(1).max(4000),
  reviewed: z.boolean().default(true),
});

/** Lists stored translation overrides, plus which static keys are missing. */
export const GET = handler(async (req: NextRequest) => {
  await requireApiUser("settings.manage");
  const locale = localeSchema.parse(req.nextUrl.searchParams.get("locale") ?? "kn");
  const rows = await prisma.translation.findMany({ where: { locale }, orderBy: { key: "asc" } });
  const stored = new Set(rows.map((row) => row.key));
  const missing = Object.keys(en).filter((key) => !stored.has(key));
  return json({ locale, rows, missing, totalKeys: Object.keys(en).length });
});

/** Creates or updates a (manually reviewed) translation. */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("settings.manage");
  const data = upsertSchema.parse(await parseJson(req));
  if (!(data.key in en)) throw new HttpError(422, "Unknown translation key", { key: "Unknown translation key" });

  const row = await prisma.translation.upsert({
    where: { locale_key: { locale: data.locale, key: data.key } },
    update: { value: data.value, reviewed: data.reviewed, source: "manual", updatedById: user.id },
    create: {
      locale: data.locale,
      key: data.key,
      value: data.value,
      reviewed: data.reviewed,
      source: "manual",
      updatedById: user.id,
    },
  });

  return json(row);
});
