import { prisma } from "./db";

function maskSensitiveInDetails(details: string | null | undefined): string | null {
  if (!details) return null;
  return details
    .replace(/(password["':\s=]+)[^\s"',}&]+/gi, "$1***REDACTED***")
    .replace(/(token["':\s=]+)[^\s"',}&]+/gi, "$1***REDACTED***")
    .replace(/\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, (m) => `XXXX-XXXX-${m.slice(-4)}`)
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, (m) => `${m.slice(0, 2)}XXXXX${m.slice(-2)}`);
}

export async function writeAudit(params: {
  actorId?: number | null;
  actorName?: string | null;
  action: string;
  entity: string;
  entityId?: string | number | null;
  details?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  actorRole?: string | null;
  result?: "SUCCESS" | "PARTIAL" | "FAILED" | "DENIED" | null;
  referenceId?: string | null;
  correlationId?: string | null;
  employeeCode?: string | null;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        actorRole: params.actorRole ?? null,
        result: params.result ?? null,
        referenceId: params.referenceId ?? params.correlationId ?? null,
        employeeCode: params.employeeCode ?? null,
        actorId: params.actorId ?? null,
        actorName: params.actorName ?? null,
        action: params.action,
        entity: params.entity,
        entityId: params.entityId != null ? String(params.entityId) : null,
        details: maskSensitiveInDetails(params.details),
        ip: params.ip ?? null,
        userAgent: params.userAgent ?? null,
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
