import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import { writeAudit } from "../../lib/audit";
import { SUPER_ADMIN, assertCanDelegate, cleanGrants } from "../../lib/access";
import { roleSchema } from "../roles";

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const actor = await requireApiUser("roles.manage");
  const { id } = await ctx.params;
  const role = await prisma.role.findUnique({ where: { id: Number(id) }, include: { moduleAccess: true } });
  if (!role) throw new HttpError(404, "Role not found");
  if (role.code === SUPER_ADMIN) throw new HttpError(400, "The Super Admin role always has full access and cannot be edited");
  if (actor.roleId === role.id && actor.roleCode !== SUPER_ADMIN) throw new HttpError(403, "You cannot change the permissions of your own role");

  const body = await parseJson(req);
  const data = roleSchema.partial().parse(body);
  if (data.name && data.name !== role.name && (await prisma.role.findFirst({ where: { name: data.name, id: { not: role.id } } }))) {
    throw new HttpError(409, "A role with this name already exists");
  }

  const before = role.moduleAccess.map((m: any) => m.grant);
  let added: string[] = [];
  let removed: string[] = [];
  const ops = [];
  if (body.grants !== undefined) {
    const grants = cleanGrants(body.grants);
    added = grants.filter((g) => !before.includes(g));
    removed = before.filter((g: any) => !grants.includes(g));
    if (actor.roleCode !== SUPER_ADMIN) assertCanDelegate(actor.grants, added);
    ops.push(
      prisma.roleModuleAccess.deleteMany({ where: { roleId: role.id } }),
      prisma.roleModuleAccess.createMany({ data: grants.map((grant) => ({ roleId: role.id, grant })) }),
    );
  }
  ops.push(prisma.role.update({ where: { id: role.id }, data: { name: data.name, description: data.description } }));
  await prisma.$transaction(ops);

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: body.grants !== undefined ? "ROLE_PERMISSIONS_CHANGED" : "ROLE_UPDATED",
    entity: "role",
    entityId: role.id,
    details: `${data.name ?? role.name} · added: ${added.join(", ") || "none"} · removed: ${removed.join(", ") || "none"}`,
    ip: clientIp(req),
  });
  return json({ ok: true });
});

export const DELETE = handler(async (req: NextRequest, ctx) => {
  const actor = await requireApiUser("roles.manage");
  const { id } = await ctx.params;
  const role = await prisma.role.findUnique({ where: { id: Number(id) }, include: { _count: { select: { users: true } } } });
  if (!role) throw new HttpError(404, "Role not found");
  if (role.isSystem) throw new HttpError(400, "Built-in roles cannot be deleted");
  if (role._count.users > 0) throw new HttpError(409, `This role is assigned to ${role._count.users} user(s). Move them to another role first.`);

  await prisma.role.delete({ where: { id: role.id } });
  await writeAudit({ actorId: actor.id, actorName: actor.name, action: "ROLE_DELETED", entity: "role", entityId: role.id, details: role.name, ip: clientIp(req) });
  return json({ ok: true });
});
