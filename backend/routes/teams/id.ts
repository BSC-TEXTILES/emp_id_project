import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import { writeAudit } from "../../lib/audit";
import { applyTeamDetails, teamSchema } from "../teams";

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const actor = await requireApiUser("teams.manage");
  const { id } = await ctx.params;
  const team = await prisma.team.findUnique({ where: { id: Number(id) } });
  if (!team) throw new HttpError(404, "Team not found");

  const body = await parseJson(req);
  const data = teamSchema.partial().parse(body);
  if (data.name && data.name !== team.name && (await prisma.team.findUnique({ where: { name: data.name } }))) {
    throw new HttpError(409, "A team with this name already exists");
  }
  await prisma.team.update({
    where: { id: team.id },
    data: { name: data.name, description: data.description, managerId: data.managerId, isActive: data.isActive },
  });
  const changes = await applyTeamDetails(actor, team.id, body);

  const parts = [
    changes.added.length || changes.removed.length ? `permissions added: ${changes.added.join(", ") || "none"}; removed: ${changes.removed.join(", ") || "none"}` : "",
    changes.joined.length ? `members added: #${changes.joined.join(", #")}` : "",
    changes.left.length ? `members removed: #${changes.left.join(", #")}` : "",
  ].filter(Boolean);
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: changes.added.length || changes.removed.length ? "TEAM_PERMISSIONS_CHANGED" : "TEAM_UPDATED",
    entity: "team",
    entityId: team.id,
    details: `${data.name ?? team.name}${parts.length ? ` · ${parts.join(" · ")}` : ""}`,
    ip: clientIp(req),
  });
  // Record membership changes on each affected user's own history too.
  for (const [ids, verb] of [[changes.joined, "added to"], [changes.left, "removed from"]] as const) {
    for (const userId of ids) {
      await writeAudit({ actorId: actor.id, actorName: actor.name, action: "USER_ACCESS_CHANGED", entity: "user", entityId: userId, details: `${verb} team ${data.name ?? team.name}`, ip: clientIp(req) });
    }
  }
  return json({ ok: true });
});

export const DELETE = handler(async (req: NextRequest, ctx) => {
  const actor = await requireApiUser("teams.manage");
  const { id } = await ctx.params;
  const team = await prisma.team.findUnique({ where: { id: Number(id) }, include: { _count: { select: { members: true } } } });
  if (!team) throw new HttpError(404, "Team not found");
  // Members simply lose the team's access (teamId is set to null by the foreign key).
  await prisma.team.delete({ where: { id: team.id } });
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: "TEAM_DELETED",
    entity: "team",
    entityId: team.id,
    details: `${team.name} (${team._count.members} members released)`,
    ip: clientIp(req),
  });
  return json({ ok: true });
});
