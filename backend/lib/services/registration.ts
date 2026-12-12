import { db } from "../db";
import { HttpError } from "../http";
import { generateEmployeeCode, reserveManualEmployeeCode } from "../employee-code";
import { createQrToken } from "../qr";
import { getSettings } from "../settings";
import { notifyRoles, HR_ROLES } from "../audit";
import { broadcast } from "../realtime";
import { recordAuditEvent } from "../audit-trail/ledger";
import type { SessionUser } from "../auth";

export type ReviewInput = {
  action: "APPROVE" | "REJECT" | "CORRECTION";
  remarks?: string;
  employeeCode?: string;
  locationId?: number;
  departmentId?: number;
  designationId?: number;
  sectionId?: number;
  subsectionId?: number;
  floorId?: number;
};

export async function reviewRegistration(registrationId: number, actor: SessionUser, input: ReviewInput, ip: string) {
  if (input.action === "APPROVE") {
    return approveRegistration(registrationId, actor, input, ip);
  }

  const registration = await db.employeeRegistration.findUnique({
    where: { id: registrationId },
    select: { id: true, fullName: true, referenceNo: true, statusCode: true, hrRemarks: true, locationId: true },
  });
  if (!registration) throw new HttpError(404, "Registration not found");
  if (registration.statusCode === "APPROVED") throw new HttpError(409, "This registration has already been approved");

  const statusCode = input.action === "REJECT" ? "REJECTED" : "CORRECTION_REQUESTED";
  // The status change and its audit event commit together or not at all.
  await db.$transaction(async (tx) => {
    await tx.employeeRegistration.update({
      where: { id: registrationId },
      data: {
        statusCode,
        hrRemarks: input.remarks ?? null,
        reviewedById: actor.id,
        reviewedAt: new Date(),
      },
    });
    await recordAuditEvent(
      {
        eventType: `REGISTRATION_${input.action}`,
        description:
          input.action === "REJECT"
            ? `HR rejected registration ${registration.referenceNo}`
            : `HR requested corrections for registration ${registration.referenceNo}`,
        actor: { id: actor.id, name: actor.name, roleCode: actor.roleCode, sessionId: actor.sessionId },
        permission: "registrations.review",
        registrationId,
        employeeName: registration.fullName,
        locationId: registration.locationId,
        entity: "employee_registration",
        entityId: registrationId,
        previousData: { status: registration.statusCode, hrRemarks: registration.hrRemarks },
        updatedData: { status: statusCode, hrRemarks: input.remarks ?? null },
        remarks: input.remarks ?? null,
        ip,
      },
      { tx },
    );
  });

  await Promise.all([
    notifyRoles(
      HR_ROLES,
      {
        type: "REGISTRATION",
        title: input.action === "REJECT" ? "Registration rejected" : "Correction requested",
        message: `${registration.fullName} (${registration.referenceNo}) was ${input.action === "REJECT" ? "rejected" : "sent back for correction"}.`,
        link: `/dashboard/registrations?status=${statusCode}`,
      },
      actor.id,
    ),
    db.auditLog
      .create({
        data: {
          actorId: actor.id,
          actorName: actor.name,
          actorRole: actor.roleCode,
          action: `REGISTRATION_${input.action}`,
          entity: "employee_registration",
          entityId: String(registrationId),
          details: input.remarks ?? null,
          ip,
        },
      })
      .catch((error: unknown) => console.error("[audit] failed to write log", error)),
  ]);

  broadcast("REGISTRATION_STATUS_CHANGED", { id: registrationId, referenceNo: registration.referenceNo, status: statusCode }, registration.locationId);
  broadcast("METRICS_UPDATED", {});

  return { status: statusCode };
}

async function approveRegistration(registrationId: number, actor: SessionUser, input: ReviewInput, ip: string) {
  const settings = await getSettings();

  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: number; statusCode: string }[]>`
      SELECT id, statusCode FROM employee_registrations WHERE id = ${registrationId} FOR UPDATE
    `;
    const locked = rows[0];
    if (!locked) throw new HttpError(404, "Registration not found");
    if (locked.statusCode === "APPROVED") throw new HttpError(409, "This registration is already approved");
    if (locked.statusCode === "REJECTED") throw new HttpError(409, "Rejected registrations cannot be approved");

    const reg = await tx.employeeRegistration.findUniqueOrThrow({ where: { id: registrationId } });

    const duplicate = await tx.employee.findFirst({ where: { mobile: reg.mobile }, select: { id: true } });
    if (duplicate) throw new HttpError(409, "An employee with this mobile number already exists");

    const locRecord = reg.locationId ? await tx.location.findUnique({ where: { id: reg.locationId } }) : null;
    const requestedCode = input.employeeCode?.trim() || reg.requestedEmployeeCode?.trim();
    const employeeCode = requestedCode
      ? await reserveManualEmployeeCode(tx, requestedCode, settings.employeeIdPrefix)
      : await generateEmployeeCode(tx, {
          prefix: settings.employeeIdPrefix,
          padding: settings.employeeIdPadding,
          location: locRecord?.name || locRecord?.code,
        });

    const employee = await tx.employee.create({
      data: {
        employeeCode,
        fullName: reg.fullName,
        guardianRelation: reg.guardianRelation ?? "FATHER",
        fatherName: reg.fatherName,
        dateOfBirth: reg.dateOfBirth,
        gender: reg.gender,
        mobile: reg.mobile,
        altMobile: reg.altMobile,
        email: reg.email,
        bloodGroup: reg.bloodGroup,
        maritalStatus: reg.maritalStatus,
        currentAddress: reg.currentAddress,
        permanentAddress: reg.permanentAddress,
        state: reg.state,
        district: reg.district,
        pincode: reg.pincode,
        presentHouse: reg.presentHouse,
        presentStreet: reg.presentStreet,
        presentArea: reg.presentArea,
        presentVillage: reg.presentVillage,
        presentCity: reg.presentCity,
        presentDistrict: reg.presentDistrict,
        presentState: reg.presentState,
        presentPincode: reg.presentPincode,
        presentCountry: reg.presentCountry,
        presentLatitude: reg.presentLatitude,
        presentLongitude: reg.presentLongitude,
        presentPlaceId: reg.presentPlaceId,
        sameAsPermanent: reg.sameAsPermanent,
        permanentHouse: reg.permanentHouse,
        permanentStreet: reg.permanentStreet,
        permanentArea: reg.permanentArea,
        permanentVillage: reg.permanentVillage,
        permanentCity: reg.permanentCity,
        permanentDistrict: reg.permanentDistrict,
        permanentState: reg.permanentState,
        permanentPincode: reg.permanentPincode,
        permanentCountry: reg.permanentCountry,
        permanentLatitude: reg.permanentLatitude,
        permanentLongitude: reg.permanentLongitude,
        permanentPlaceId: reg.permanentPlaceId,
        photoPath: reg.photoPath,
        statusCode: "ACTIVE",
        departmentId: input.departmentId ?? reg.departmentId,
        sectionId: input.sectionId ?? reg.sectionId,
        subsectionId: input.subsectionId ?? reg.subsectionId,
        floorId: input.floorId ?? reg.floorId,
        designationId: input.designationId ?? reg.designationId,
        locationId: input.locationId ?? reg.locationId,
        employmentTypeId: reg.employmentTypeId,
        reportingManagerId: reg.reportingManagerId,
        joiningDate: reg.joiningDate ?? new Date(),
        assignedFloor: reg.assignedFloor,
        highestQualification: reg.highestQualification,
        educationDetails: reg.educationDetails,
        previousCompany: reg.previousCompany,
        previousExperience: reg.previousExperience,
        totalExperience: reg.totalExperience,
        skills: reg.skills,
        certifications: reg.certifications,
        otherInformation: reg.otherInformation,
        emergencyContactName: reg.emergencyContactName,
        emergencyContactPhone: reg.emergencyContactPhone,
        emergencyContactRelation: reg.emergencyContactRelation,
        bankName: reg.bankName,
        accountHolderName: reg.accountHolderName,
        accountNumberEnc: reg.accountNumber,
        ifscCode: reg.ifscCode,
        branch: reg.branch,
        aadhaarEnc: reg.aadhaarNumber,
        panEnc: reg.panNumber,
        createdById: actor.id,
      },
    });

    if (reg.photoPath) {
      await tx.employeePhoto.create({
        data: {
          employeeId: employee.id,
          filePath: reg.photoPath,
          mimeType: reg.photoPath.endsWith(".png") ? "image/png" : reg.photoPath.endsWith(".webp") ? "image/webp" : "image/jpeg",
          size: 0,
          isPrimary: true,
          uploadedById: actor.id,
        },
      });
    }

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

    if (reg.bankName || reg.accountNumber) {
      await tx.employeeBankDetail.create({
        data: {
          employeeId: employee.id,
          bankName: reg.bankName || "Bank",
          accountHolderName: reg.accountHolderName || reg.fullName,
          accountNumberEncrypted: reg.accountNumber || "",
          accountNumberMasked: reg.accountNumber ? `****${reg.accountNumber.slice(-4)}` : "",
          ifscCode: reg.ifscCode || "",
          branchName: reg.branch || null,
          verificationStatus: "VERIFIED",
          isSalaryAccount: true,
        },
      });
    }

    const qr = await createQrToken(employee.id, actor.id, tx);

    await tx.employeeRegistration.update({
      where: { id: registrationId },
      data: {
        statusCode: "APPROVED",
        hrRemarks: input.remarks ?? null,
        reviewedById: actor.id,
        reviewedAt: new Date(),
        approvedEmployeeId: employee.id,
      },
    });

    await tx.employeeActivityLog.create({
      data: {
        employeeId: employee.id,
        actorId: actor.id,
        action: "EMPLOYEE_CREATED",
        details: `Created from registration ${reg.referenceNo} with employee ID ${employeeCode}`,
      },
    });

    const legacy = await tx.auditLog.create({
      data: {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.roleCode,
        action: "REGISTRATION_APPROVED",
        entity: "employee",
        entityId: String(employee.id),
        employeeCode,
        details: `Registration ${reg.referenceNo} approved; employee ID ${employeeCode}`,
        ip,
      },
    });

    // Lifecycle events are part of the approval transaction: if any cannot be
    // stored the approval rolls back instead of leaving an untracked employee.
    const auditActor = { id: actor.id, name: actor.name, roleCode: actor.roleCode, sessionId: actor.sessionId };
    const subject = {
      employeeId: employee.id,
      employeeCode,
      employeeName: employee.fullName,
      registrationId,
      locationId: employee.locationId,
    };
    await recordAuditEvent(
      {
        ...subject,
        eventType: "HR_VERIFICATION_COMPLETED",
        description: `HR verified the details of registration ${reg.referenceNo}`,
        actor: auditActor,
        permission: "registrations.review",
        entity: "employee_registration",
        entityId: registrationId,
        ip,
      },
      { tx },
    );
    await recordAuditEvent(
      {
        ...subject,
        eventType: "REGISTRATION_APPROVED",
        description: `HR approved registration ${reg.referenceNo}; employee ID ${employeeCode}`,
        actor: auditActor,
        permission: "registrations.review",
        entity: "employee_registration",
        entityId: registrationId,
        previousData: { status: locked.statusCode },
        updatedData: { status: "APPROVED", employeeCode, employeeId: employee.id },
        remarks: input.remarks ?? null,
        legacyAuditId: (legacy as { id?: number } | null)?.id ?? null,
        ip,
      },
      { tx },
    );
    await recordAuditEvent(
      {
        ...subject,
        eventType: "EMPLOYEE_CREATED",
        description: `Employee record ${employeeCode} created from registration ${reg.referenceNo}`,
        actor: auditActor,
        entity: "employee",
        entityId: employee.id,
        updatedData: {
          employeeCode,
          fullName: employee.fullName,
          locationId: employee.locationId,
          departmentId: employee.departmentId,
          designationId: employee.designationId,
        },
        ip,
      },
      { tx },
    );
    await recordAuditEvent(
      {
        ...subject,
        eventType: "QR_GENERATED",
        description: `ID card QR code generated for ${employeeCode}`,
        actor: auditActor,
        entity: "employee",
        entityId: employee.id,
        ip,
      },
      { tx },
    );

    await tx.notification.createMany({
      data: (
        await tx.user.findMany({
          where: { status: "ACTIVE", role: { code: { in: HR_ROLES } }, id: { not: actor.id } },
          select: { id: true },
        })
      ).map((u) => ({
        userId: u.id,
        type: "REGISTRATION",
        title: "Registration approved",
        message: `${reg.fullName} was approved with employee ID ${employeeCode}.`,
        link: `/dashboard/employees/${employee.id}`,
      })),
    });

    broadcast("EMPLOYEE_CREATED", {
      id: employee.id,
      employeeCode,
      fullName: employee.fullName,
      locationId: employee.locationId,
    });
    broadcast("REGISTRATION_STATUS_CHANGED", { id: registrationId, status: "APPROVED" });
    broadcast("METRICS_UPDATED", {});

    return { employeeId: employee.id, employeeCode, qrToken: qr.token };
  });
}
