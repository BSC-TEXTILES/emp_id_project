import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, clientIp } from "../../lib/http";
import { writeAudit } from "../../lib/audit";
import {
  ID_CARD_SETTING_KEYS,
  PUBLIC_PROFILE_FIELDS,
  getIdCardConfig,
  normalizeWebsite,
  type PublicProfileFieldKey,
} from "../../lib/id-card/config";

/** GET/PATCH /api/settings/id-card — ID card back-side text and public QR profile visibility. */

const fieldShape = Object.fromEntries(PUBLIC_PROFILE_FIELDS.map((f) => [f.key, z.boolean()])) as Record<PublicProfileFieldKey, z.ZodBoolean>;

const schema = z.object({
  legalName: z.string().trim().min(2, "Enter the company name printed on the card").max(80),
  website: z
    .string()
    .trim()
    .max(200)
    .refine((v) => v === "" || normalizeWebsite(v) !== "", "Enter a valid website such as www.houseofbsc.com"),
  returnMode: z.enum(["company", "store"]),
  returnAddress: z
    .string()
    .trim()
    .max(300)
    .refine((v) => v.split(/\r?\n/).filter((l) => l.trim()).length <= 3, "Use at most 3 lines"),
  returnPhone: z.string().trim().max(30).regex(/^[0-9+()\-\s]*$/, "Use digits, spaces, + - ( ) only"),
  profileFields: z.object(fieldShape),
});

export const GET = handler(async () => {
  await requireApiUser("settings.manage");
  const config = await getIdCardConfig();
  return json({ config, fields: PUBLIC_PROFILE_FIELDS });
});

export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireApiUser("settings.manage");
  const data = schema.parse(await parseJson(req));
  const before = await getIdCardConfig();

  const values: Record<string, string> = {
    [ID_CARD_SETTING_KEYS.legalName]: data.legalName,
    [ID_CARD_SETTING_KEYS.website]: data.website ? normalizeWebsite(data.website) : "",
    [ID_CARD_SETTING_KEYS.returnMode]: data.returnMode,
    [ID_CARD_SETTING_KEYS.returnAddress]: data.returnAddress.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join("\n"),
    [ID_CARD_SETTING_KEYS.returnPhone]: data.returnPhone,
    [ID_CARD_SETTING_KEYS.profileFields]: JSON.stringify(data.profileFields),
  };
  await db.$transaction(
    Object.entries(values).map(([key, value]) =>
      db.systemSetting.upsert({
        where: { key },
        update: { value },
        create: { key, value, group: "id_card", dataType: key === ID_CARD_SETTING_KEYS.profileFields ? "json" : "string" },
      }),
    ),
  );

  const visibilityChanges = PUBLIC_PROFILE_FIELDS.filter((f) => before.profileFields[f.key] !== data.profileFields[f.key]).map(
    (f) => `${f.label}: ${data.profileFields[f.key] ? "shown" : "hidden"}`,
  );
  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "ID_CARD_SETTINGS_UPDATED",
    entity: "system_settings",
    entityId: "id_card",
    details: visibilityChanges.length ? `Public profile visibility changed — ${visibilityChanges.join("; ")}` : "ID card settings updated",
    permission: "settings.manage",
    ip: clientIp(req),
  });

  return json({ ok: true, config: await getIdCardConfig() });
});
