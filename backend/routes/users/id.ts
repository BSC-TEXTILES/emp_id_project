import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import { userUpdateSchema } from "../../lib/validation";
import { writeAudit } from "../../lib/audit";

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const actor = await requireApiUser("users.manage");
  const { id } = await ctx.params;
  const userId = Number(id);
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) throw new HttpError(404, "User not found");

  const body = await parseJson(req);
  const data = userUpdateSchema.parse(body);

  if (data.email && data.email !== target.email) {
    const clash = await prisma.user.findUnique({ where: { email: data.email }, select: { id: true } });
    if (clash) throw new HttpError(409, "Another user already uses this email address");
  }

  // Prevent locking yourself out of user management.
  if (userId === actor.id && (data.status && data.status !== "ACTIVE" || data.roleId)) {
    if (data.roleId) {
      const role = await prisma.role.findUnique({ where: { id: data.roleId } });
      if (!role?.code.includes("SUPER_ADMIN")) {
        throw new HttpError(400, "You cannot remove your own super administrator role");
      }
    }
    if (data.status && data.status !== "ACTIVE") throw new HttpError(400, "You cannot deactivate your own account");
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      name: data.name,
      email: data.email,
      phone: data.phone,
      roleId: data.roleId,
      locationId: data.locationId ?? null,
      status: data.status,
    },
  });

  if (data.status && data.status !== "ACTIVE") {
    await prisma.session.deleteMany({ where: { userId } });
  }

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: "USER_UPDATED",
    entity: "user",
    entityId: userId,
    details: data.email,
    ip: clientIp(req),
  });

  return json({ ok: true });
});

export const DELETE = handler(async (req: NextRequest, ctx) => {
  const actor = await requireApiUser("users.manage");
  const { id } = await ctx.params;
  const userId = Number(id);
  if (userId === actor.id) throw new HttpError(400, "You cannot delete your own account");

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) throw new HttpError(404, "User not found");

  // Deactivate rather than delete so audit history keeps its author.
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { status: "INACTIVE" } }),
    prisma.session.deleteMany({ where: { userId } }),
  ]);

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: "USER_DEACTIVATED",
    entity: "user",
    entityId: userId,
    details: target.email,
    ip: clientIp(req),
  });

  return json({ ok: true });
});
