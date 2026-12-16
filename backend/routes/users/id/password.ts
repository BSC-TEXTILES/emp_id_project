import { assertCanManageUser } from "../../../lib/access";
import { NextRequest } from "next/server";
import { hashPassword as hash } from "../../../lib/security/password";
import { db } from "../../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../../lib/http";
import { passwordResetSchema } from "../../../lib/validation";
import { writeAudit } from "../../../lib/audit";

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const actor = await requireApiUser("users.manage");
  const { id } = await ctx.params;
  const userId = Number(id);
  const data = passwordResetSchema.parse(await parseJson(req));

  const target = await db.user.findUnique({ where: { id: userId }, include: { role: { select: { code: true } } } });
  if (!target) throw new HttpError(404, "User not found");
  await assertCanManageUser(actor, target.role.code, target.locationId);

  const passwordHash = await hash(data.password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash, passwordChangedAt: new Date() } });
    await tx.session.deleteMany({ where: { userId } });
  });

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: "PASSWORD_RESET",
    entity: "user",
    entityId: userId,
    details: `Password reset for ${target.email}`,
    ip: clientIp(req),
  });

  return json({ ok: true });
});
