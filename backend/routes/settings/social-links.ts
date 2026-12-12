import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, clientIp } from "../../lib/http";
import { writeAudit } from "../../lib/audit";
import { SOCIAL_PLATFORMS, listSocialLinks, socialLinkSchema } from "../../lib/id-card/social";

/** GET/POST /api/settings/social-links — official company accounts for the public QR profile. */

export const GET = handler(async () => {
  await requireApiUser("settings.manage");
  return json({ links: await listSocialLinks(false), platforms: SOCIAL_PLATFORMS });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("settings.manage");
  const data = socialLinkSchema.parse(await parseJson(req));
  const created = await db.companySocialLink.create({ data: { ...data, updatedById: user.id } });
  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "SOCIAL_LINK_CREATED",
    entity: "company_social_links",
    entityId: (created as { id: number }).id,
    details: `${data.label}: ${data.url}${data.isActive ? "" : " (hidden)"}`,
    permission: "settings.manage",
    ip: clientIp(req),
  });
  return json({ link: created }, { status: 201 });
});
