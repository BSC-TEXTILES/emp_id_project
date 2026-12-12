import type { DbTypes } from "../../database/types";
import { createQrToken } from "../qr";
import { HR_ROLES } from "../audit";
import { recordAuditEvent } from "../audit-trail/ledger";
import type { SessionUser } from "../auth";

type Tx = DbTypes.TransactionClient;

export type OnboardedEmployee = {
  id: number;
  employeeCode: string;
  fullName: string;
  locationId: number | null;
  floorId: number | null;
  departmentId: number | null;
  sectionId: number | null;
  subsectionId: number | null;
  designationId: number | null;
  reportingManagerId: number | null;
};

/**
 * Everything that follows HR / admin approval of a new employee, whichever way
 * the employee arrived (self-registration or job application). Runs inside the
 * approval transaction, so the employee is never left half on-boarded:
 *
 *  - org assignment history row
 *  - active QR token (the ID card is rendered from the record on demand)
 *  - employee activity log
 *  - lifecycle events: employee created → management approval → ID card
 *    generation → QR code → ID card issued (which completes the lifecycle)
 *  - notifications to the other HR users
 *
 * The caller records the source-specific approval event first
 * (REGISTRATION_APPROVED or CANDIDATE_APPROVED).
 */
export async function completeOnboarding(
  tx: Tx,
  input: {
    employee: OnboardedEmployee;
    actor: SessionUser;
    ip: string | null;
    /** e.g. "registration REG-…" or "job application #12". */
    sourceLabel: string;
    registrationId?: number | null;
    remarks?: string | null;
    permission: string;
  },
) {
  const { employee, actor, ip, sourceLabel, remarks, permission } = input;
  const registrationId = input.registrationId ?? null;

  await tx.employeeDepartmentAssignment.create({
    data: {
      employeeId: employee.id,
      storeId: employee.locationId,
      floorId: employee.floorId,
      departmentId: employee.departmentId,
      sectionId: employee.sectionId,
      subsectionId: employee.subsectionId,
      designationId: employee.designationId,
      reportingManagerId: employee.reportingManagerId,
    },
  });

  const qr = await createQrToken(employee.id, actor.id, tx);

  await tx.employeeActivityLog.create({
    data: {
      employeeId: employee.id,
      actorId: actor.id,
      action: "EMPLOYEE_CREATED",
      details: `Created from ${sourceLabel} with employee ID ${employee.employeeCode}`,
    },
  });

  const auditActor = { id: actor.id, name: actor.name, roleCode: actor.roleCode, sessionId: actor.sessionId };
  const subject = {
    employeeId: employee.id,
    employeeCode: employee.employeeCode,
    employeeName: employee.fullName,
    registrationId,
    locationId: employee.locationId,
    actor: auditActor,
    entity: "employee",
    entityId: employee.id,
    ip,
  };
  const steps: Array<{ eventType: string; description: string; permission?: string; remarks?: string | null; updatedData?: unknown }> = [
    {
      eventType: "EMPLOYEE_CREATED",
      description: `Employee record ${employee.employeeCode} created from ${sourceLabel}`,
      updatedData: {
        employeeCode: employee.employeeCode,
        fullName: employee.fullName,
        locationId: employee.locationId,
        departmentId: employee.departmentId,
        designationId: employee.designationId,
      },
    },
    { eventType: "MANAGEMENT_APPROVED", description: `Management approval completed on approval of ${employee.employeeCode}`, permission, remarks: remarks ?? null },
    { eventType: "QR_GENERATED", description: `ID card QR code generated for ${employee.employeeCode}` },
    { eventType: "ID_CARD_GENERATED", description: `ID card generated for ${employee.employeeCode}` },
    { eventType: "ID_CARD_ISSUED", description: `Employee lifecycle completed and ID card issued for ${employee.employeeCode}` },
  ];
  // Lifecycle events share the approval transaction: if one cannot be stored the
  // approval rolls back instead of leaving an untracked employee.
  for (const step of steps) {
    await recordAuditEvent({ ...subject, ...step }, { tx });
  }

  const recipients = (await tx.user.findMany({
    where: { status: "ACTIVE", role: { code: { in: HR_ROLES } }, id: { not: actor.id } },
    select: { id: true },
  })) as Array<{ id: number }>;
  if (recipients.length) {
    await tx.notification.createMany({
      data: recipients.map((u) => ({
        userId: u.id,
        type: "REGISTRATION",
        title: "New employee on-boarded",
        message: `${employee.fullName} was approved with employee ID ${employee.employeeCode}. ID card and QR code are ready.`,
        link: `/dashboard/employees/${employee.id}`,
      })),
    });
  }

  return { qrToken: qr.token as string };
}
