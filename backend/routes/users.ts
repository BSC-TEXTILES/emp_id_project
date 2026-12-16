import { NextRequest } from "next/server";
import { hashPassword as hash } from "../lib/security/password";
import { db } from "../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../lib/http";
import { userCreateSchema } from "../lib/validation";
import { writeAudit } from "../lib/audit";
import { assertCanAssignRole, assertCanAssignTeam, assertCanDelegate, cleanGrants } from "../lib/access";
import { employeeWhereFor } from "../lib/scope";
import type { SessionUser } from "../lib/auth";

export const USER_LIST_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  role: { select: { id: true, code: true, name: true } },
  location: { select: { id: true, name: true, code: true } },
  team: { select: { id: true, name: true } },
  department: { select: { id: true, name: true } },
  reportingManager: { select: { id: true, name: true } },
  employee: { select: { id: true, employeeCode: true, fullName: true } },
  _count: { select: { moduleAccess: true } },
} as const;

export const GET = handler(async () => {
  await requireApiUser("users.manage");
  const [users, roles, locations, teams, departments] = await Promise.all([
    db.user.findMany({ orderBy: { name: "asc" }, select: USER_LIST_SELECT }),
    db.role.findMany({ orderBy: { name: "asc" }, select: { id: true, code: true, name: true, description: true } }),
    db.location.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.team.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return json({ users, roles, locations, teams, departments });
});

/** Parses an optional foreign key: "", null or undefined → null. */
export function optionalId(value: unknown): number | null {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(422, "Invalid selection");
  return n;
}

export async function validateEmployeeLink(actor: SessionUser, employeeId: number, excludeUserId?: number): Promise<void> {
  const emp = await db.employee.findFirst({ where: { id: employeeId }, select: { id: true } });
  if (!emp) throw new HttpError(422, "Selected employee was not found");
  if (actor.restricted) {
    const visible = await db.employee.count({ where: { AND: [{ id: employeeId }, employeeWhereFor(actor)] } });
    if (!visible) throw new HttpError(403, "You can only link employees you have access to");
  }
  const taken = await db.user.findFirst({
    where: { employeeId, ...(excludeUserId ? { NOT: { id: excludeUserId } } : {}) },
    select: { name: true },
  });
  if (taken) throw new HttpError(409, `That employee is already linked to the login of ${taken.name}`);
}

export const POST = handler(async (req: NextRequest) => {
  const actor = await requireApiUser("users.manage");
  const body = await parseJson(req);
  const data = userCreateSchema.parse(body);
  const teamId = optionalId(body.teamId);
  const departmentId = optionalId(body.departmentId);
  const reportingManagerId = optionalId(body.reportingManagerId);
  const employeeId = optionalId(body.employeeId);
  // Optional individual overrides chosen in the Add User window.
  const grants = body.grants === undefined ? [] : cleanGrants(body.grants);
  const denies = body.denies === undefined ? [] : cleanGrants(body.denies);

  const existing = await db.user.findUnique({ where: { email: data.email }, select: { id: true } });
  if (existing) throw new HttpError(409, "A user with this email address already exists");

  const role = await db.role.findUnique({ where: { id: data.roleId } });
  if (!role) throw new HttpError(422, "Select a valid role");
  await assertCanAssignRole(actor, data.roleId);
  if (actor.locationScoped) {
    if (!data.locationId || !actor.scopeLocationIds.includes(data.locationId)) {
      throw new HttpError(403, "You can only create users within your assigned locations");
    }
  }
  if (teamId) await assertCanAssignTeam(actor, teamId);
  if (employeeId) await validateEmployeeLink(actor, employeeId);
  if (actor.roleCode !== "SUPER_ADMIN") assertCanDelegate(actor.grants, grants);

  const passwordHash = await hash(data.password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const created = await db.user.create({
    data: {
      name: data.name,
      email: data.email,
      phone: data.phone,
      passwordHash,
      roleId: data.roleId,
      locationId: data.locationId ?? null,
      status: data.status,
      teamId,
      departmentId,
      reportingManagerId,
      employeeId,
      createdById: actor.id,
      moduleAccess: {
        create: [
          ...grants.map((grant) => ({ grant, effect: "GRANT" as const })),
          ...denies.filter((d) => !grants.includes(d)).map((grant) => ({ grant, effect: "DENY" as const })),
        ],
      },
    },
    select: { id: true, name: true, email: true },
  });

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    action: "USER_CREATED",
    entity: "user",
    entityId: created.id,
    details: `${created.email} (${role.name})${grants.length || denies.length ? ` · overrides: +${grants.length} / -${denies.length}` : ""}`,
    ip: clientIp(req),
  });

  return json(created, { status: 201 });
});
