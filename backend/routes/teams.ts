import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../lib/http";
import { writeAudit } from "../lib/audit";
import { SUPER_ADMIN, assertCanDelegate, cleanGrants } from "../lib/access";

export const teamSchema = z.object({
  name: z.string().trim().min(2, "Team name is required").max(80),
  description: z.string().trim().max(255).optional().nullable(),
  managerId: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.number().int().positive().nullable()).optional(),
  isActive: z.boolean().optional(),
});

export async function listTeams() {
  const teams = await db.team.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      description: true,
      isActive: true,
      manager: { select: { id: true, name: true } },
      moduleAccess: { select: { grant: true } },
      members: {
        orderBy: { name: "asc" },
        select: { id: true, name: true, email: true, status: true, role: { select: { name: true } }, _count: { select: { moduleAccess: true } } },
      },
    },
  });
  return teams.map((t) => ({ ...t, grants: t.moduleAccess.map((m: any) => m.grant), moduleAccess: undefined }));
}

export const GET = handler(async () => {
  await requireApiUser("teams.view");
  const [teams, users] = await Promise.all([
    listTeams(),
    db.user.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, teamId: true } }),
  ]);
  return json({ teams, users });
});

/** Shared by create and update: applies grants and the member list. */
export async function applyTeamDetails(
  actor: { id: number; roleCode: string; grants: string[]; locationScoped?: boolean; scopeLocationIds?: number[] },
  teamId: number,
  body: Record<string, unknown>,
) {
  const result: { added: string[]; removed: string[]; joined: number[]; left: number[] } = { added: [], removed: [], joined: [], left: [] };
  if (body.grants !== undefined) {
    const grants = cleanGrants(body.grants);
    const before = (await db.teamModuleAccess.findMany({ where: { teamId } })).map((g) => g.grant);
    result.added = grants.filter((g) => !before.includes(g));
    result.removed = before.filter((g) => !grants.includes(g));
    // Team access reaches every member, so the same no-escalation rule applies.
    if (actor.roleCode !== SUPER_ADMIN) assertCanDelegate(actor.grants, result.added);
    await db.$transaction(async (tx) => {
      await tx.teamModuleAccess.deleteMany({ where: { teamId } });
      await tx.teamModuleAccess.createMany({ data: grants.map((grant) => ({ teamId, grant })) });
    });
  }
  if (body.memberIds !== undefined) {
    if (!Array.isArray(body.memberIds) || body.memberIds.some((v) => !Number.isInteger(v))) {
      throw new HttpError(422, "Members must be a list of user IDs");
    }
    const ids = body.memberIds as number[];
    if (actor.locationScoped && ids.length > 0) {
      const targetUsers = await db.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, locationId: true },
      });
      const outOfScope = targetUsers.some((u) => !u.locationId || !(actor.scopeLocationIds ?? []).includes(u.locationId));
      if (outOfScope) {
        throw new HttpError(403, "Cannot assign users from outside your location scope");
      }
    }
    const current = (await db.user.findMany({ where: { teamId }, select: { id: true } })).map((u) => u.id);
    result.joined = ids.filter((id) => !current.includes(id));
    result.left = current.filter((id) => !ids.includes(id));
    if (result.joined.length && actor.roleCode !== SUPER_ADMIN) {
      const teamGrants = (await db.teamModuleAccess.findMany({ where: { teamId } })).map((g) => g.grant);
      assertCanDelegate(actor.grants, teamGrants);
    }
    // A user belongs to one team, so adding them here transfers them from their previous team.
    await db.$transaction(async (tx) => {
      await tx.user.updateMany({ where: { id: { in: result.left } }, data: { teamId: null } });
      await tx.user.updateMany({ where: { id: { in: result.joined } }, data: { teamId } });
    });
  }
  return result;
}

export const POST = handler(async (req: NextRequest) => {
  const actor = await requireApiUser("teams.manage");
  const body = await parseJson(req);
  const data = teamSchema.parse(body);
  if (await db.team.findUnique({ where: { name: data.name } })) throw new HttpError(409, "A team with this name already exists");

  const team = await db.team.create({
    data: { name: data.name, description: data.description ?? null, managerId: data.managerId ?? null, isActive: data.isActive ?? true },
  });
  const changes = await applyTeamDetails(actor, team.id, body);

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: "TEAM_CREATED",
    entity: "team",
    entityId: team.id,
    details: `${team.name} · ${changes.added.length} permissions · ${changes.joined.length} members`,
    ip: clientIp(req),
  });
  return json(team, { status: 201 });
});
