import { NextRequest } from "next/server";
import { db } from "../lib/db";
import { requireApiUser, handler, json, parseJson } from "../lib/http";
import { settingsSchema } from "../lib/validation";
import { writeAudit } from "../lib/audit";

export const GET = handler(async () => {
  await requireApiUser("settings.manage");
  const settings = await db.systemSetting.findMany({ orderBy: { key: "asc" } });
  return json({ settings });
});

export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireApiUser("settings.manage");
  const raw = await parseJson(req);
  const data = settingsSchema.parse(raw);

  const entries = Object.entries(data).filter(([, value]) => value !== undefined);
  await db.$transaction(
    entries.map(([key, value]) =>
      db.systemSetting.upsert({
        where: { key },
        update: { value: String(value) },
        create: { key, value: String(value) },
      }),
    ),
  );

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "SETTINGS_UPDATED",
    entity: "system_settings",
    details: entries.map(([key]) => key).join(", "),
  });

  return json({ ok: true });
});
