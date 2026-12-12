import { NextRequest } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { db, query } from "../../lib/db";
import { can } from "../../lib/auth";
import { handler, json, parseJson, requireApiUser, HttpError, clientIp } from "../../lib/http";
import { assertEmployeeIdInScope } from "../../lib/scope";
import { HR_ROLES, notifyRoles, writeAudit } from "../../lib/audit";
import { broadcast } from "../../lib/realtime";
import { recordAuditEvent } from "../../lib/audit-trail/ledger";
import { LIFECYCLE_ACTIONS, type LifecycleAction } from "../../lib/audit-trail/catalog";

const schema = z.object({
  employeeId: z.coerce.number().int().positive(),
  action: z.enum(Object.keys(LIFECYCLE_ACTIONS) as [LifecycleAction, ...LifecycleAction[]]),
  remarks: z.string().trim().max(1000).optional(),
});

const NEEDS_REMARKS: LifecycleAction[] = ["MANAGEMENT_REJECT", "MANAGEMENT_REQUEST_CHANGES", "DEACTIVATE_CARD", "REQUEST_REPLACEMENT"];

/**
 * POST /api/audit/lifecycle — management approval and card issue steps.
 * Each action is authorised on the server, validated against the employee's
 * current state, and committed together with its audit event.
 */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const body = schema.parse(await parseJson(req));
  const def = LIFECYCLE_ACTIONS[body.action];
  if (!can(user, def.permission)) throw new HttpError(403, "You do not have permission to perform this action");
  if (NEEDS_REMARKS.includes(body.action) && !body.remarks) {
    throw new HttpError(422, "Remarks are required for this action", { remarks: "Please enter remarks" });
  }
  await assertEmployeeIdInScope(user, body.employeeId);

  const employee = await db.employee.findUnique({
    where: { id: body.employeeId },
    select: { id: true, employeeCode: true, fullName: true, locationId: true },
  });
  if (!employee) throw new HttpError(404, "Employee not found");
  const ip = clientIp(req);

  const latest = async (types: string[]) => {
    const rows = await query<{ eventType: string }[]>(
      `SELECT eventType FROM audit_transaction_logs WHERE employeeId = ? AND eventType IN (${types.map(() => "?").join(",")}) ORDER BY id DESC LIMIT 1`,
      [employee.id, ...types],
    );
    return rows[0]?.eventType ?? null;
  };
  const activeQr = await db.employeeQrToken.findFirst({ where: { employeeId: employee.id, isActive: true }, select: { id: true } });

  let eventType: string = def.eventType;
  let previousData: Record<string, unknown> | undefined;
  let updatedData: Record<string, unknown> | undefined;

  switch (body.action) {
    case "MANAGEMENT_APPROVE":
    case "MANAGEMENT_REJECT":
    case "MANAGEMENT_REQUEST_CHANGES": {
      const last = await latest(["MANAGEMENT_APPROVED", "MANAGEMENT_REJECTED", "MANAGEMENT_CHANGES_REQUESTED"]);
      if (last === def.eventType && body.action === "MANAGEMENT_APPROVE") {
        throw new HttpError(409, "Management approval is already recorded for this employee");
      }
      previousData = { managementStatus: last ?? "PENDING" };
      updatedData = { managementStatus: def.eventType };
      break;
    }
    case "PRINT": {
      if (!activeQr) throw new HttpError(409, "This employee has no active ID card to print");
      const printed = await latest(["ID_CARD_PRINTED", "ID_CARD_REPRINTED"]);
      if (printed) eventType = "ID_CARD_REPRINTED";
      break;
    }
    case "ISSUE": {
      if (!activeQr) throw new HttpError(409, "Generate the employee's ID card (active QR code) before issuing it");
      previousData = { cardStatus: (await latest(["ID_CARD_ISSUED", "ID_CARD_DEACTIVATED"])) ?? "NOT_ISSUED" };
      updatedData = { cardStatus: "ID_CARD_ISSUED" };
      break;
    }
    case "ACKNOWLEDGE": {
      if ((await latest(["ID_CARD_ISSUED", "ID_CARD_DEACTIVATED"])) !== "ID_CARD_ISSUED") {
        throw new HttpError(409, "The card must be issued before receipt can be acknowledged");
      }
      break;
    }
    case "DEACTIVATE_CARD": {
      if (!activeQr) throw new HttpError(409, "This employee has no active card to deactivate");
      previousData = { qrActive: true };
      updatedData = { qrActive: false };
      break;
    }
    case "REQUEST_REPLACEMENT":
      break;
  }

  const event = await db.$transaction(async (tx) => {
    if (body.action === "DEACTIVATE_CARD") {
      await tx.employeeQrToken.updateMany({
        where: { employeeId: employee.id, isActive: true },
        data: { isActive: false, revokedAt: new Date() },
      });
    }

    const baseSubject = {
      employeeId: employee.id,
      employeeCode: employee.employeeCode,
      employeeName: employee.fullName,
      locationId: employee.locationId,
      entity: "employee",
      entityId: employee.id,
      ip,
    };

    const recorded = await recordAuditEvent(
      {
        ...baseSubject,
        eventType,
        description: `${user.name}: ${eventType.replace(/_/g, " ").toLowerCase()} for ${employee.employeeCode}`,
        permission: def.permission,
        previousData,
        updatedData,
        remarks: body.remarks ?? null,
      },
      { tx },
    );

    if (body.action === "MANAGEMENT_APPROVE") {
      if (!activeQr) {
        const token = `QR_${employee.employeeCode}_${crypto.randomBytes(16).toString("hex")}`;
        await tx.employeeQrToken.create({
          data: { employeeId: employee.id, token, isActive: true, createdById: user.id },
        });
        await recordAuditEvent(
          {
            ...baseSubject,
            eventType: "QR_GENERATED",
            description: `ID card QR code generated for ${employee.employeeCode}`,
            permission: def.permission,
          },
          { tx },
        );
      }
      await recordAuditEvent(
        {
          ...baseSubject,
          eventType: "ID_CARD_GENERATED",
          description: `ID card generated on management approval for ${employee.employeeCode}`,
          permission: def.permission,
        },
        { tx },
      );
      await recordAuditEvent(
        {
          ...baseSubject,
          eventType: "ID_CARD_ISSUED",
          description: `Employee lifecycle completed and ID card issued for ${employee.employeeCode}`,
          permission: def.permission,
        },
        { tx },
      );
    }

    return recorded;
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: eventType,
    entity: "employee",
    entityId: employee.id,
    employeeCode: employee.employeeCode,
    details: body.remarks ?? null,
    ip,
    skipLedger: true,
  });

  const notify: Partial<Record<string, string>> = {
    MANAGEMENT_APPROVED: "Management approval completed",
    MANAGEMENT_REJECTED: "Management rejected an employee",
    MANAGEMENT_CHANGES_REQUESTED: "Management requested changes",
    ID_CARD_ISSUED: "ID card issued",
    ID_CARD_DEACTIVATED: "ID card deactivated",
  };
  if (notify[eventType]) {
    await notifyRoles(
      HR_ROLES,
      {
        type: "LIFECYCLE",
        title: notify[eventType]!,
        message: `${employee.fullName} (${employee.employeeCode})${body.remarks ? `: ${body.remarks}` : ""}`,
        link: `/dashboard/lifecycle/${employee.id}`,
      },
      user.id,
    );
    broadcast("LIFECYCLE_UPDATED", { employeeId: employee.id, employeeCode: employee.employeeCode, fullName: employee.fullName, eventType }, employee.locationId);
  }

  return json({ ok: true, eventType, eventId: event?.id ?? null, transactionId: event?.transactionId ?? null });
});
