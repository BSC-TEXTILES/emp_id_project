import { NextRequest } from "next/server";
import { hash } from "@node-rs/argon2";
import { prisma } from "../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../lib/http";
import { userCreateSchema } from "../lib/validation";
import { writeAudit } from "../lib/audit";

export const GET = handler(async () => {
  await requireApiUser("users.manage");
  const users = await prisma.user.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      status: true,
      lastLoginAt: true,
      createdAt: true,
      role: { select: { id: true, code: true, name: true } },
      location: { select: { id: true, name: true } },
    },
  });
  const roles = await prisma.role.findMany({ orderBy: { name: "asc" }, select: { id: true, code: true, name: true, description: true } });
  const locations = await prisma.location.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return json({ users, roles, locations });
});

export const POST = handler(async (req: NextRequest) => {
  const actor = await requireApiUser("users.manage");
  const data = userCreateSchema.parse(await parseJson(req));

  const existing = await prisma.user.findUnique({ where: { email: data.email }, select: { id: true } });
  if (existing) throw new HttpError(409, "A user with this email address already exists");

  const role = await prisma.role.findUnique({ where: { id: data.roleId } });
  if (!role) throw new HttpError(422, "Select a valid role");

  const passwordHash = await hash(data.password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const created = await prisma.user.create({
    data: {
      name: data.name,
      email: data.email,
      phone: data.phone,
      passwordHash,
      roleId: data.roleId,
      locationId: data.locationId ?? null,
      status: data.status,
      createdById: actor.id,
    },
    select: { id: true, name: true, email: true },
  });

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: "USER_CREATED",
    entity: "user",
    entityId: created.id,
    details: `${created.email} (${role.name})`,
    ip: clientIp(req),
  });

  return json(created, { status: 201 });
});
