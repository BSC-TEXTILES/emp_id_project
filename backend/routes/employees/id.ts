import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import {assertEmployeeIdInScope} from "../../lib/scope";
import { employeeUpdateSchema } from "../../lib/validation";
import { encryptSecret, decryptSecret, maskAccount, maskAadhaar, maskPan } from "../../lib/crypto";
import { HR_ROLES, logActivity, notifyRoles, writeAudit } from "../../lib/audit";
import { resolveOrgAssignment } from "../../lib/org";
import { resolveAddressPayload } from "../../lib/services/address-payload";
import { broadcast } from "../../lib/realtime";
import { deleteEmployeeCompletely, parseId, requireDeleteUser } from "../../lib/deletion";
import { keepLocked, redactEmployee, sectionAccess } from "../../lib/sections";
import { calculateWorkExperience } from "../../lib/work-experience";
import { afterEmployeeStoreTransfer } from "../../lib/attendance/service";

export const GET = handler(async (_req: NextRequest, ctx) => {
  const user = await requireApiUser("employees.view");
  const { id } = await ctx.params;
  const employee = await db.employee.findUnique({
    where: { id: Number(id) },
    include: {
      department: true,
      section: true,
      subsection: true,
      floor: true,
      designation: true,
      location: true,
      employmentType: true,
      reportingManager: true,
      status: true,
      departmentAssignment: true,
      assignmentHistory: {
        orderBy: { effectiveAt: "desc" },
        take: 20,
        include: { changedBy: { select: { name: true } } },
      },
    },
  });
  if (!employee) throw new HttpError(404, "Employee not found");
  await assertEmployeeIdInScope(user, employee.id);

  return json(redactEmployee({
    ...employee,
    accountNumberMasked: maskAccount(decryptSecret(employee.accountNumberEnc)),
    aadhaarMasked: maskAadhaar(decryptSecret(employee.aadhaarEnc)),
    panMasked: maskPan(decryptSecret(employee.panEnc)),
    accountNumberEnc: undefined,
    aadhaarEnc: undefined,
    panEnc: undefined,
    photoUrl: employee.photoPath ? `/api/employees/${employee.id}/photo` : null,
    workExperience: calculateWorkExperience(employee.joiningDate),
  }, sectionAccess(user)));
});

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("employees.edit");
  const { id } = await ctx.params;
  const employeeId = Number(id);
  const existing = await db.employee.findUnique({
    where: { id: employeeId },
    include: {
      department: { select: { name: true } },
      section: { select: { name: true } },
      subsection: { select: { name: true } },
    },
  });
  if (!existing) throw new HttpError(404, "Employee not found");
  await assertEmployeeIdInScope(user, existing.id);

  const body = await parseJson(req);
  // Fields of sections this user may not edit keep their stored values.
  const access = sectionAccess(user);
  if (!access.edit.size) throw new HttpError(403, "You do not have permission to edit any section of this profile");
  const locked = keepLocked(body, existing as unknown as Record<string, unknown>, access);
  const data = employeeUpdateSchema.parse(body);

  if (data.mobile) {
    const clash = await db.employee.findFirst({
      where: { mobile: data.mobile.replace(/^\+91[-]?/, ""), NOT: { id: employeeId } },
      select: { employeeCode: true },
    });
    if (clash) throw new HttpError(409, `Mobile number belongs to ${clash.employeeCode}`);
  }

  let codeChanged = false;
  let newEmployeeCode = existing.employeeCode;
  if (data.employeeCode && data.employeeCode !== existing.employeeCode) {
    const codeClash = await db.employee.findUnique({
      where: { employeeCode: data.employeeCode },
      select: { id: true, fullName: true },
    });
    if (codeClash && codeClash.id !== employeeId) {
      throw new HttpError(409, `Employee ID ${data.employeeCode} is already assigned to ${codeClash.fullName}`);
    }
    newEmployeeCode = data.employeeCode;
    codeChanged = true;
  }

  // Only fields that were actually submitted take part in the assignment check,
  // so editing an unrelated field never clears an organisation assignment.
  const storeChanged = data.locationId !== undefined && data.locationId !== existing.locationId;
  const departmentChanged = data.departmentId !== undefined && data.departmentId !== existing.departmentId;
  const sectionChanged = data.sectionId !== undefined && data.sectionId !== existing.sectionId;

  const effectiveAssignment = {
    storeId: data.locationId !== undefined ? data.locationId : existing.locationId,
    floorId: data.floorId !== undefined ? data.floorId : storeChanged ? undefined : existing.floorId,
    departmentId: data.departmentId !== undefined ? data.departmentId : existing.departmentId,
    sectionId:
      data.sectionId !== undefined ? data.sectionId : departmentChanged ? undefined : existing.sectionId,
    subsectionId:
      data.subsectionId !== undefined
        ? data.subsectionId
        : sectionChanged || departmentChanged
          ? undefined
          : existing.subsectionId,
  };
  const assignment = await resolveOrgAssignment(effectiveAssignment, {
    existing: {
      storeId: existing.locationId,
      floorId: existing.floorId,
      departmentId: existing.departmentId,
      sectionId: existing.sectionId,
      subsectionId: existing.subsectionId,
    },
  });

  const address = resolveAddressPayload(data as unknown as Record<string, unknown>, existing as unknown as Record<string, unknown>);

  const orgChanged =
    assignment.storeId !== existing.locationId ||
    assignment.floorId !== existing.floorId ||
    assignment.departmentId !== existing.departmentId ||
    assignment.sectionId !== existing.sectionId ||
    assignment.subsectionId !== existing.subsectionId;

  const fromPath = [existing.department?.name, existing.section?.name, existing.subsection?.name].filter(Boolean).join(" › ") || "Unassigned";
  const [toDepartment, toSection, toSubsection, toFloor] = await Promise.all([
    assignment.departmentId ? db.department.findUnique({ where: { id: assignment.departmentId }, select: { name: true } }) : null,
    assignment.sectionId ? db.employeeSection.findUnique({ where: { id: assignment.sectionId }, select: { name: true } }) : null,
    assignment.subsectionId ? db.subsection.findUnique({ where: { id: assignment.subsectionId }, select: { name: true } }) : null,
    assignment.floorId ? db.floor.findUnique({ where: { id: assignment.floorId }, select: { name: true } }) : null,
  ]);
  const toPath = [toDepartment?.name, toSection?.name, toSubsection?.name].filter(Boolean).join(" › ") || "Unassigned";

  const updated = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM employees WHERE id = ${employeeId} FOR UPDATE`;

    const employee = await tx.employee.update({
      where: { id: employeeId },
      data: {
        ...(codeChanged ? { employeeCode: newEmployeeCode } : {}),
        fullName: data.fullName,
        ...(data.guardianRelation ? { guardianRelation: data.guardianRelation } : {}),
        fatherName: data.fatherName,
        dateOfBirth: data.dateOfBirth,
        gender: data.gender,
        mobile: data.mobile.replace(/^\+91[-]?/, ""),
        altMobile: data.altMobile,
        email: data.email,
        bloodGroup: data.bloodGroup,
        maritalStatus: data.maritalStatus,
        currentAddress: address.presentLine || data.currentAddress,
        permanentAddress: address.permanentLine || data.permanentAddress,
        state: address.present.state || data.state,
        district: address.present.district || data.district,
        pincode: address.present.pincode || data.pincode,
        departmentId: assignment.departmentId,
        sectionId: assignment.sectionId,
        subsectionId: assignment.subsectionId,
        floorId: assignment.floorId,
        locationId: assignment.storeId,
        designationId: data.designationId ?? existing.designationId,
        employmentTypeId: data.employmentTypeId,
        reportingManagerId: data.reportingManagerId,
        joiningDate: data.joiningDate,
        assignedFloor: toFloor?.name ?? data.assignedFloor,
        highestQualification: data.highestQualification,
        educationDetails: data.educationDetails,
        previousCompany: data.previousCompany,
        previousExperience: data.previousExperience,
        totalExperience: data.totalExperience,
        skills: data.skills,
        certifications: data.certifications,
        otherInformation: data.otherInformation,
        emergencyContactName: data.emergencyContactName,
        emergencyContactPhone: data.emergencyContactPhone,
        emergencyContactRelation: data.emergencyContactRelation,
        bankName: data.bankName,
        accountHolderName: data.accountHolderName,
        ...(data.accountNumber ? { accountNumberEnc: encryptSecret(data.accountNumber) } : {}),
        ifscCode: data.ifscCode,
        branch: data.branch,
        ...(data.aadhaarNumber ? { aadhaarEnc: encryptSecret(data.aadhaarNumber) } : {}),
        ...(data.panNumber ? { panEnc: encryptSecret(data.panNumber) } : {}),
        ...address.columns,
      },
    });

    await tx.employeeDepartmentAssignment.upsert({
      where: { employeeId },
      update: {
        storeId: assignment.storeId,
        floorId: assignment.floorId,
        departmentId: assignment.departmentId,
        sectionId: assignment.sectionId,
        subsectionId: assignment.subsectionId,
        designationId: employee.designationId,
        reportingManagerId: employee.reportingManagerId,
      },
      create: {
        employeeId,
        storeId: assignment.storeId,
        floorId: assignment.floorId,
        departmentId: assignment.departmentId,
        sectionId: assignment.sectionId,
        subsectionId: assignment.subsectionId,
        designationId: employee.designationId,
        reportingManagerId: employee.reportingManagerId,
      },
    });

    if (orgChanged) {
      await tx.departmentAssignmentHistory.create({
        data: {
          employeeId,
          fromDepartmentId: existing.departmentId,
          toDepartmentId: assignment.departmentId,
          fromPath,
          toPath,
          reason: "Employee record updated",
          changedById: user.id,
        },
      });
      await tx.employeeActivityLog.create({
        data: {
          employeeId,
          actorId: user.id,
          action: "DEPARTMENT_UPDATED",
          details: `${fromPath} → ${toPath}`,
        },
      });
    }

    return employee;
  });

  await Promise.all([
    logActivity({
      employeeId,
      actorId: user.id,
      action: "EMPLOYEE_UPDATED",
      details: `Details updated by ${user.name}`,
    }),
    notifyRoles(
      HR_ROLES,
      {
        type: "EMPLOYEE",
        title: "Employee record updated",
        message: `${existing.fullName} (${existing.employeeCode}) was updated by ${user.name}.`,
        link: `/dashboard/employees/${employeeId}`,
      },
      user.id,
    ),
    writeAudit({
      actorId: user.id,
      actorName: user.name,
      action: "EMPLOYEE_UPDATED",
      entity: "employee",
      entityId: employeeId,
      employeeId,
      employeeCode: updated.employeeCode,
      permission: "employees.edit",
      ...changeSnapshot(existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, Object.keys(data)),
      details: `${existing.employeeCode} details edited${codeChanged ? `; Employee ID changed to ${newEmployeeCode}` : ""}${orgChanged ? `; assignment ${fromPath} → ${toPath}` : ""}${locked.length ? `; ignored  field(s) in sections without edit access` : ""}`,
      ip: clientIp(req),
    }),
  ]);

  if (updated.locationId !== existing.locationId) {
    await afterEmployeeStoreTransfer({
      user,
      employeeId,
      fromLocationId: existing.locationId,
      toLocationId: updated.locationId,
      reason: "Updated from employee profile",
    });
  }

  broadcast("EMPLOYEE_UPDATED", {
    id: updated.id,
    employeeCode: updated.employeeCode,
    fullName: updated.fullName,
    locationId: updated.locationId,
  });
  broadcast("METRICS_UPDATED", {});

  return json({ id: updated.id, employeeCode: updated.employeeCode });
});

/**
 * Complete employee deletion. Body: { confirmEmployeeCode: "<employee ID>" }.
 * Employees with statutory/financial records are anonymised instead (see lib/deletion.ts).
 */
export const DELETE = handler(async (req: NextRequest, ctx) => {
  const { id } = await ctx.params;
  const employeeId = parseId(id, "employee");
  const user = await requireDeleteUser(req, "employees.delete", { entity: "employee", entityId: employeeId });

  const scoped = await db.employee.findUnique({ where: { id: employeeId }, select: { id: true, locationId: true } });
  if (!scoped) throw new HttpError(404, "Employee not found or already deleted");
  await assertEmployeeIdInScope(user, scoped.id);

  const body = await parseJson(req).catch(() => ({}) as Record<string, unknown>);
  const confirm = typeof body.confirmEmployeeCode === "string" ? body.confirmEmployeeCode.slice(0, 40) : "";
  if (!confirm) throw new HttpError(422, "Type the Employee ID to confirm deletion");

  const result = await deleteEmployeeCompletely({ employeeId, confirmEmployeeCode: confirm, actor: user, ip: clientIp(req) });

  broadcast(result.mode === "DELETED" ? "EMPLOYEE_DELETED" : "EMPLOYEE_UPDATED", { id: employeeId, employeeCode: result.employeeCode });
  broadcast("METRICS_UPDATED", {});

  return json({
    ok: true,
    mode: result.mode,
    referenceId: result.referenceId,
    filesFailed: result.filesFailed,
    message:
      result.mode === "DELETED"
        ? `Employee ${result.employeeCode} deleted permanently`
        : `Employee ${result.employeeCode} anonymised. Loan, payroll and PF/ESI records were retained as legally required`,
  });
});

/** Before/after values of the fields that actually changed (secrets are redacted by the audit ledger). */
function changeSnapshot(before: Record<string, unknown>, after: Record<string, unknown>, keys: string[]) {
  const norm = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null || v === "" ? null : String(v));
  const changed = keys.filter((k) => k in after && norm(before[k]) !== norm(after[k]));
  return {
    previousData: Object.fromEntries(changed.map((k) => [k, before[k] ?? null])),
    updatedData: Object.fromEntries(changed.map((k) => [k, after[k] ?? null])),
  };
}
