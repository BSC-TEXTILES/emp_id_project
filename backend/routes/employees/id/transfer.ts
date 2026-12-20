import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "../../../lib/db";
import { handler, json, parseJson, requireApiUser, HttpError, clientIp } from "../../../lib/http";
import {assertEmployeeIdInScope} from "../../../lib/scope";
import { assignmentPathLabel, resolveAssignmentPath, resolveOrgAssignment } from "../../../lib/org";
import { notifyRoles, HR_ROLES } from "../../../lib/audit";
import { recordAuditEvent } from "../../../lib/audit-trail/ledger";
import { afterEmployeeStoreTransfer } from "../../../lib/attendance/service";

const optionalId = z.preprocess(
  (value) => (value === "" || value === null || value === undefined ? undefined : Number(value)),
  z.number().int().positive().optional(),
);

const transferSchema = z.object({
  storeId: optionalId,
  floorId: optionalId,
  departmentId: optionalId,
  sectionId: optionalId,
  subsectionId: optionalId,
  designationId: optionalId,
  reportingManagerId: optionalId,
  reason: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.string().trim().max(255).optional(),
  ),
});

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("employees.edit");
  const { id } = await ctx.params;
  const employeeId = Number(id);
  if (!Number.isInteger(employeeId)) throw new HttpError(400, "Invalid employee id");

  const body = await parseJson(req);
  const data = transferSchema.parse(body);

  if (
    data.storeId === undefined &&
    data.floorId === undefined &&
    data.departmentId === undefined &&
    data.sectionId === undefined &&
    data.subsectionId === undefined &&
    data.designationId === undefined &&
    data.reportingManagerId === undefined
  ) {
    throw new HttpError(422, "Select the new organisational assignment");
  }

  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    include: {
      department: { select: { id: true, name: true, storeId: true, floorId: true } },
      section: { select: { id: true, name: true } },
      subsection: { select: { id: true, name: true } },
      designation: { select: { id: true, name: true } },
      reportingManager: { select: { id: true, name: true } },
    },
  });
  if (!employee) throw new HttpError(404, "Employee not found");
  await assertEmployeeIdInScope(user, employee.id);

  const storeChanged = data.storeId !== undefined && data.storeId !== employee.locationId;
  const departmentChanged = data.departmentId !== undefined && data.departmentId !== employee.departmentId;
  const sectionChanged = data.sectionId !== undefined && data.sectionId !== employee.sectionId;

  // Changing a parent clears the stale child unless a new child is supplied.
  const resolved = await resolveOrgAssignment(
    {
      storeId: data.storeId ?? employee.locationId,
      floorId: data.floorId ?? (storeChanged ? undefined : employee.floorId),
      departmentId: data.departmentId ?? employee.departmentId,
      sectionId: data.sectionId ?? (departmentChanged ? undefined : employee.sectionId),
      subsectionId:
        data.subsectionId ?? (sectionChanged || departmentChanged ? undefined : employee.subsectionId),
    },
    {
      existing: {
        storeId: employee.locationId,
        floorId: employee.floorId,
        departmentId: employee.departmentId,
        sectionId: employee.sectionId,
        subsectionId: employee.subsectionId,
      },
    },
  );

  const designationId = data.designationId ?? employee.designationId;
  const reportingManagerId = data.reportingManagerId ?? employee.reportingManagerId;

  if (designationId) {
    const designation = await db.designation.findUnique({ where: { id: designationId } });
    if (!designation || !designation.isActive) {
      throw new HttpError(422, "Selected designation is not available", { designationId: "Selected designation is not available" });
    }
  }
  if (reportingManagerId) {
    const manager = await db.reportingManager.findUnique({ where: { id: reportingManagerId } });
    if (!manager || !manager.isActive) {
      throw new HttpError(422, "Selected reporting manager is not available", {
        reportingManagerId: "Selected reporting manager is not available",
      });
    }
  }

  const fromPath = assignmentPathLabel({
    department: employee.department,
    section: employee.section,
    subsection: employee.subsection,
  }) || "Unassigned";
  const toPath = await resolveAssignmentPath(resolved);

  const unchanged =
    resolved.storeId === employee.locationId &&
    resolved.floorId === employee.floorId &&
    resolved.departmentId === employee.departmentId &&
    resolved.sectionId === employee.sectionId &&
    resolved.subsectionId === employee.subsectionId &&
    designationId === employee.designationId &&
    reportingManagerId === employee.reportingManagerId;

  if (unchanged) throw new HttpError(422, "The employee already has this assignment");

  const floor = resolved.floorId ? await db.floor.findUnique({ where: { id: resolved.floorId }, select: { name: true } }) : null;

  const result = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM employees WHERE id = ${employeeId} FOR UPDATE`;

    const updated = await tx.employee.update({
      where: { id: employeeId },
      data: {
        locationId: resolved.storeId,
        floorId: resolved.floorId,
        departmentId: resolved.departmentId,
        sectionId: resolved.sectionId,
        subsectionId: resolved.subsectionId,
        designationId,
        reportingManagerId,
        ...(floor ? { assignedFloor: floor.name } : {}),
      },
      select: { id: true, employeeCode: true },
    });

    await tx.employeeDepartmentAssignment.upsert({
      where: { employeeId },
      update: {
        storeId: resolved.storeId,
        floorId: resolved.floorId,
        departmentId: resolved.departmentId,
        sectionId: resolved.sectionId,
        subsectionId: resolved.subsectionId,
        designationId,
        reportingManagerId,
        effectiveFrom: new Date(),
      },
      create: {
        employeeId,
        storeId: resolved.storeId,
        floorId: resolved.floorId,
        departmentId: resolved.departmentId,
        sectionId: resolved.sectionId,
        subsectionId: resolved.subsectionId,
        designationId,
        reportingManagerId,
      },
    });

    const history = await tx.departmentAssignmentHistory.create({
      data: {
        employeeId,
        fromDepartmentId: employee.departmentId,
        toDepartmentId: resolved.departmentId,
        fromPath,
        toPath,
        reason: data.reason ?? null,
        changedById: user.id,
      },
      select: { id: true },
    });

    const activityLog = await tx.employeeActivityLog.create({
      data: {
        employeeId,
        actorId: user.id,
        action: "DEPARTMENT_TRANSFERRED",
        details: `${fromPath} → ${toPath}${data.reason ? ` (${data.reason})` : ""}`,
      },
      select: { id: true },
    });

    const legacyAudit = await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorName: user.name,
        actorRole: user.roleCode,
        result: "SUCCESS",
        employeeCode: updated.employeeCode,
        action: "EMPLOYEE_TRANSFERRED",
        entity: "employee",
        entityId: String(employeeId),
        details: `${updated.employeeCode}: ${fromPath} → ${toPath}${data.reason ? ` — ${data.reason}` : ""}`,
        ip: clientIp(req),
        userAgent: req.headers.get("user-agent"),
      },
      select: { id: true },
    });

    await recordAuditEvent(
      {
        eventType: "EMPLOYEE_TRANSFERRED",
      description: `${updated.employeeCode}: ${fromPath} → ${toPath}`,
      result: "SUCCESS",
      actor: user,
      permission: "employees.edit",
      employeeId,
      employeeCode: updated.employeeCode,
      employeeName: employee.fullName,
      locationId: resolved.storeId,
      entity: "employee",
      entityId: employeeId,
      previousData: {
        locationId: employee.locationId,
        floorId: employee.floorId,
        departmentId: employee.departmentId,
        sectionId: employee.sectionId,
        subsectionId: employee.subsectionId,
        designationId: employee.designationId,
        reportingManagerId: employee.reportingManagerId,
        path: fromPath,
      },
      updatedData: {
        locationId: resolved.storeId,
        floorId: resolved.floorId,
        departmentId: resolved.departmentId,
        sectionId: resolved.sectionId,
        subsectionId: resolved.subsectionId,
        designationId,
        reportingManagerId,
        path: toPath,
      },
      remarks: data.reason ?? null,
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
      legacyAuditId: legacyAudit.id,
      activityLogId: activityLog.id,
    }, { tx });

    return { employeeId: updated.id, employeeCode: updated.employeeCode, historyId: history.id };
  });

  if (resolved.storeId !== employee.locationId) {
    // Store change: status history, closing an open check-in and store alerts (attendance module).
    await afterEmployeeStoreTransfer({
      user,
      employeeId,
      fromLocationId: employee.locationId,
      toLocationId: resolved.storeId,
      reason: data.reason ?? null,
    });
  }

  await notifyRoles(
    HR_ROLES,
    {
      type: "EMPLOYEE",
      title: "Employee transferred",
      message: `${employee.fullName} (${employee.employeeCode}) moved from ${fromPath} to ${toPath}.`,
      link: `/dashboard/employees/${employeeId}`,
    },
    user.id,
  );

  return json({ ...result, fromPath, toPath });
});

export const GET = handler(async (_req: NextRequest, ctx) => {
  const user = await requireApiUser("employees.view");
  const { id } = await ctx.params;
  const employeeId = Number(id);
  const employee = await db.employee.findUnique({ where: { id: employeeId }, select: { id: true, locationId: true } });
  if (!employee) throw new HttpError(404, "Employee not found");
  await assertEmployeeIdInScope(user, employee.id);

  const history = await db.departmentAssignmentHistory.findMany({
    where: { employeeId },
    orderBy: { effectiveAt: "desc" },
    include: {
      fromDepartment: { select: { name: true } },
      toDepartment: { select: { name: true } },
      changedBy: { select: { name: true } },
    },
  });
  return json(history);
});
