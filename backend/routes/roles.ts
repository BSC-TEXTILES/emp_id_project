import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../lib/http";
import { writeAudit } from "../lib/audit";
import { SUPER_ADMIN, assertCanDelegate, cleanGrants } from "../lib/access";

export const roleSchema = z.object({
  name: z.string().trim().min(2, "Role name is required").max(80),
  description: z.string().trim().max(255).optional().nullable(),
});

export async function listRoles() {
  const roles = await prisma.role.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      isSystem: true,
      moduleAccess: { select: { grant: true } },
      users: { select: { id: true, name: true, email: true, status: true }, orderBy: { name: "asc" } },
    },
  });
  return roles.map((r) => ({ ...r, grants: r.moduleAccess.map((m: any) => m.grant), moduleAccess: undefined }));
}

export const GET = handler(async () => {
  await requireApiUser("roles.manage");
  return json({ roles: await listRoles() });
});

/** Creates a custom role, optionally copying another role's permissions. */
export const POST = handler(async (req: NextRequest) => {
  const actor = await requireApiUser("roles.manage");
  const body = await parseJson(req);
  const data = roleSchema.parse(body);

  let grants = body.grants === undefined ? [] : cleanGrants(body.grants);
  if (body.copyFromId) {
    const source = await prisma.role.findUnique({ where: { id: Number(body.copyFromId) }, select: { moduleAccess: { select: { grant: true } } } });
    if (!source) throw new HttpError(404, "Role to copy was not found");
    grants = source.moduleAccess.map((m: any) => m.grant);
  }
  if (actor.roleCode !== SUPER_ADMIN) assertCanDelegate(actor.grants, grants);

  if (await prisma.role.findFirst({ where: { name: data.name } })) throw new HttpError(409, "A role with this name already exists");
  const code = `CUSTOM_${data.name.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 28)}_${Date.now().toString(36).toUpperCase()}`;

  const role = await prisma.role.create({
    data: {
      code,
      name: data.name,
      description: data.description ?? null,
      isSystem: false,
      moduleAccess: { create: grants.map((grant) => ({ grant })) },
    },
  });

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: "ROLE_CREATED",
    entity: "role",
    entityId: role.id,
    details: `${role.name}${body.copyFromId ? ` (copied from role #${body.copyFromId})` : ""} · ${grants.length} permissions`,
    ip: clientIp(req),
  });
  return json(role, { status: 201 });
});
