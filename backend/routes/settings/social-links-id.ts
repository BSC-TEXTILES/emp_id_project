import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, clientIp, HttpError } from "../../lib/http";
import { writeAudit } from "../../lib/audit";
import { socialLinkSchema } from "../../lib/id-card/social";

/** PATCH/DELETE /api/settings/social-links/:id */

async function load(idParam: string) {
  const id = Number(idParam);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, "Account not found");
  const row = await db.companySocialLink.findUnique({ where: { id } });
  if (!row) throw new HttpError(404, "Account not found");
  return row as { id: number; label: string; url: string };
}

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("settings.manage");
  const { id } = await ctx.params;
  const existing = await load(id);
  const data = socialLinkSchema.parse(await parseJson(req));
  const updated = await db.companySocialLink.update({ where: { id: existing.id }, data: { ...data, updatedById: user.id } });
  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "SOCIAL_LINK_UPDATED",
    entity: "company_social_links",
    entityId: existing.id,
    details: `${existing.label} (${existing.url}) → ${data.label} (${data.url})${data.isActive ? "" : " (hidden)"}`,
    permission: "settings.manage",
    ip: clientIp(req),
  });
  return json({ link: updated });
});

export const DELETE = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("settings.manage");
  const { id } = await ctx.params;
  const existing = await load(id);
  await db.companySocialLink.delete({ where: { id: existing.id } });
  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "SOCIAL_LINK_DELETED",
    entity: "company_social_links",
    entityId: existing.id,
    details: `${existing.label}: ${existing.url}`,
    permission: "settings.manage",
    ip: clientIp(req),
  });
  return json({ ok: true });
});
