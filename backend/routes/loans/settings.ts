import { z } from "zod";
import { db } from "../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { can } from "../../lib/auth";

const settingSchema = z.object({
  key: z.string().trim().min(1).max(80),
  value: z.string().max(5000),
  description: z.string().max(255).optional(),
  dataType: z.enum(["string", "integer", "decimal", "boolean"]).default("string"),
});

export const GET = handler(async req => {
  const user = await requireApiUser("loans.view");
  if (!can(user, "loans.view")) throw new HttpError(403, "Loan access is not permitted");

  const settings = await db.loanSetting.findMany({ orderBy: { key: "asc" } });
  return json(settings);
});

export const POST = handler(async req => {
  const user = await requireApiUser("settings.manage");
  if (!can(user, "settings.manage")) throw new HttpError(403, "Settings management access required");

  const input = settingSchema.parse(await req.json());

  const setting = await db.loanSetting.upsert({
    where: { key: input.key },
    update: { value: input.value, description: input.description, dataType: input.dataType, updatedAt: new Date() },
    create: input,
  });

  return json(setting);
});

export const PATCH = handler(async req => {
  const user = await requireApiUser("settings.manage");
  if (!can(user, "settings.manage")) throw new HttpError(403, "Settings management access required");

  const input = z.object({ key: z.string().trim().min(1).max(80), value: z.string().max(5000) }).parse(await req.json());

  const setting = await db.loanSetting.update({
    where: { key: input.key },
    data: { value: input.value, updatedAt: new Date() },
  });

  return json(setting);
});