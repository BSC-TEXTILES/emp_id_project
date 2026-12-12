import { db } from "./db";
import { getAuditContext } from "./audit-trail/context";
import { recordAuditEvent } from "./audit-trail/ledger";

function maskSensitiveInDetails(details: string | null | undefined): string | null {
  if (!details) return null;
  return details
    .replace(/(password["':\s=]+)[^\s"',}&]+/gi, "$1***REDACTED***")
    .replace(/(token["':\s=]+)[^\s"',}&]+/gi, "$1***REDACTED***")
    .replace(/\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, (m) => `XXXX-XXXX-${m.slice(-4)}`)
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, (m) => `${m.slice(0, 2)}XXXXX${m.slice(-2)}`);
}

export type WriteAuditParams = {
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
  /** Audit-trail extras (all optional). */
  employeeId?: number | null;
  registrationId?: number | null;
  previousData?: unknown;
  updatedData?: unknown;
  remarks?: string | null;
  permission?: string | null;
  metadata?: Record<string, unknown>;
  /** The caller already recorded this event in the ledger (e.g. inside its transaction). */
  skipLedger?: boolean;
};

/** Resolves which employee / registration a legacy audit row is about. */
function auditSubject(params: WriteAuditParams) {
  const numericId = params.entityId != null && /^\d+$/.test(String(params.entityId)) ? Number(params.entityId) : null;
  return {
    employeeId: params.employeeId ?? (params.entity === "employee" ? numericId : null),
    registrationId:
      params.registrationId ?? (params.entity === "employee_registration" || params.entity === "registration" ? numericId : null),
  };
}

/**
 * Writes the classic audit_logs row and appends the same event to the
 * tamper-evident audit ledger (audit_transaction_logs). Never throws: a ledger
 * write that fails is spooled to disk and retried.
 */
export async function writeAudit(params: WriteAuditParams) {
  let legacyId: number | null = null;
  try {
    const row = await db.auditLog.create({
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
    legacyId = (row as { id?: number } | null)?.id ?? null;
  } catch (error) {
    console.error("[audit] failed to write log", error);
  }

  if (params.skipLedger) return;
  try {
    const ctxActor = getAuditContext()?.actor ?? null;
    const actor =
      params.actorId != null
        ? {
            id: params.actorId,
            name: params.actorName ?? ctxActor?.name ?? "Unknown",
            roleCode: params.actorRole ?? (ctxActor?.id === params.actorId ? ctxActor.roleCode : ""),
            sessionId: ctxActor?.id === params.actorId ? ctxActor.sessionId : null,
          }
        : undefined; // fall back to the request's authenticated user (or none)
    const subject = auditSubject(params);
    await recordAuditEvent({
      eventType: params.action,
      description: maskSensitiveInDetails(params.details) ?? undefined,
      result: params.result ?? "SUCCESS",
      actor,
      permission: params.permission ?? null,
      employeeId: subject.employeeId,
      employeeCode: params.employeeCode ?? null,
      registrationId: subject.registrationId,
      entity: params.entity,
      entityId: params.entityId ?? null,
      previousData: params.previousData,
      updatedData: params.updatedData,
      remarks: params.remarks ?? null,
      metadata: params.referenceId || params.correlationId
        ? { ...(params.metadata ?? {}), referenceId: params.referenceId ?? params.correlationId }
        : params.metadata,
      ip: params.ip ?? undefined,
      userAgent: params.userAgent ?? undefined,
      legacyAuditId: legacyId,
    });
  } catch (error) {
    console.error("[audit-trail] failed to record event", error);
  }
}

export async function logActivity(params: {
  employeeId: number;
  actorId?: number | null;
  action: string;
  details?: string | null;
}) {
  try {
    await db.employeeActivityLog.create({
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
    const users = await db.user.findMany({
      where: {
        status: "ACTIVE",
        role: { code: { in: roleCodes } },
        ...(actorId ? { id: { not: actorId } } : {}),
      },
      select: { id: true },
    });
    if (!users.length) return;
    await db.notification.createMany({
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
