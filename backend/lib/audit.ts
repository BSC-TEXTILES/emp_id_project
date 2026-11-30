import { prisma } from "./db";

export async function writeAudit(params: {
  actorId?: number | null;
  actorName?: string | null;
  action: string;
  entity: string;
  entityId?: string | number | null;
  details?: string | null;
  ip?: string | null;
  actorRole?: string | null;
  result?: "SUCCESS" | "PARTIAL" | "FAILED" | "DENIED" | null;
  referenceId?: string | null;
  employeeCode?: string | null;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        actorRole: params.actorRole ?? null,
        result: params.result ?? null,
        referenceId: params.referenceId ?? null,
        employeeCode: params.employeeCode ?? null,
        actorId: params.actorId ?? null,
        actorName: params.actorName ?? null,
        action: params.action,
        entity: params.entity,
        entityId: params.entityId != null ? String(params.entityId) : null,
        details: params.details ?? null,
        ip: params.ip ?? null,
      },
    });
  } catch (error) {
    console.error("[audit] failed to write log", error);
  }
}

export async function logActivity(params: {
  employeeId: number;
  actorId?: number | null;
  action: string;
  details?: string | null;
}) {
  try {
    await prisma.employeeActivityLog.create({
      data: {
        employeeId: params.employeeId,
        actorId: params.actorId ?? null,
        action: params.action,
        details: params.details ?? null,
      },
    });
  } catch (error) {
    console.error("[activity] failed to write log", error);
  }
}

export async function notifyRoles(
  roleCodes: string[],
  payload: { type: string; title: string; message?: string; link?: string },
  actorId?: number | null,
) {
  try {
    const users = await prisma.user.findMany({
      where: {
        status: "ACTIVE",
        role: { code: { in: roleCodes } },
        ...(actorId ? { id: { not: actorId } } : {}),
      },
      select: { id: true },
    });
    if (!users.length) return;
    await prisma.notification.createMany({
      data: users.map((u) => ({
        userId: u.id,
        type: payload.type,
        title: payload.title,
        message: payload.message ?? null,
        link: payload.link ?? null,
      })),
    });
  } catch (error) {
    console.error("[notify] failed to create notifications", error);
  }
}

export const HR_ROLES = ["SUPER_ADMIN", "HR_ADMIN", "HR_EXECUTIVE"];
