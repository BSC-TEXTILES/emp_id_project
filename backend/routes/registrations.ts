import { narrow, registrationWhereFor } from "../lib/scope";
import { NextRequest } from "next/server";
import type { DbTypes } from "../database/types";
import { db } from "../lib/db";
import { handler, json, HttpError, requireApiUser, clientIp } from "../lib/http";
import { getSessionUser } from "../lib/auth";
import { getSettings, isPublicRegistrationLocked } from "../lib/settings";
import { registrationSchema } from "../lib/validation";
import { saveUploadedFile, ALLOWED_IMAGE_TYPES, deleteStoredFile } from "../lib/storage";
import { encryptSecret, randomReference } from "../lib/crypto";
import { notifyRoles, writeAudit, HR_ROLES } from "../lib/audit";
import { rateLimit, rateLimitKey } from "../lib/rate-limit";
import { resolveOrgAssignment } from "../lib/org";
import { resolveAddressPayload } from "../lib/services/address-payload";
import { broadcast } from "../lib/realtime";
import { recordAuditEvent } from "../lib/audit-trail/ledger";

export const POST = handler(async (req: NextRequest) => {
  const settings = await getSettings();
  if (isPublicRegistrationLocked(settings)) {
    const sessionUser = await getSessionUser();
    const canCreateInternal =
      sessionUser &&
      (sessionUser.roleCode === "SUPER_ADMIN" || sessionUser.permissions.includes("registrations.create"));
    if (!canCreateInternal) {
      throw new HttpError(403, settings.publicRegistrationLockMessage || "Given time is over. Connect to the admin.");
    }
  }

  const ip = clientIp(req);
  const limit = rateLimit(rateLimitKey("registration", ip), 10, 60 * 60_000);
  if (!limit.ok) throw new HttpError(429, "Too many registrations from this device. Please try again later.");

  const form = await req.formData();
  const raw: Record<string, unknown> = {};
  form.forEach((value, key) => {
    if (typeof value === "string") raw[key] = value;
  });
  const data = registrationSchema.parse(raw);
  const assignment = await resolveOrgAssignment({
    storeId: data.locationId,
    floorId: data.floorId,
    departmentId: data.departmentId,
    sectionId: data.sectionId,
    subsectionId: data.subsectionId,
  });
  const address = resolveAddressPayload(data as unknown as Record<string, unknown>);

  const photo = form.get("photo");
  if (!(photo instanceof File) || photo.size === 0) {
    throw new HttpError(422, "Employee photograph is required", { photo: "Employee photograph is required" });
  }

  const mobile = data.mobile.replace(/^\+91[-\s]?/, "");
  const requestedCode = data.requestedEmployeeCode?.trim().toUpperCase();

  const [existingEmployee, existingRegistration, existingCodeEmployee, existingCodeReg] = await Promise.all([
    db.employee.findFirst({ where: { mobile }, select: { employeeCode: true } }),
    db.employeeRegistration.findFirst({
      where: { mobile, statusCode: { in: ["PENDING", "APPROVED", "CORRECTION_REQUESTED"] } },
      select: { referenceNo: true },
    }),
    requestedCode
      ? db.employee.findUnique({ where: { employeeCode: requestedCode }, select: { employeeCode: true, fullName: true } })
      : null,
    requestedCode
      ? db.employeeRegistration.findFirst({
          where: { requestedEmployeeCode: requestedCode, statusCode: { in: ["PENDING", "CORRECTION_REQUESTED"] } },
          select: { referenceNo: true },
        })
      : null,
  ]);

  if (existingEmployee) {
    throw new HttpError(409, "An employee with this mobile number already exists. Contact HR for corrections.");
  }
  if (existingRegistration) {
    throw new HttpError(
      409,
      `A registration with this mobile number is already in progress (${existingRegistration.referenceNo}).`,
    );
  }
  if (existingCodeEmployee) {
    throw new HttpError(
      409,
      `Employee ID ${requestedCode} already exists and is assigned to ${existingCodeEmployee.fullName}. Please choose a unique Employee ID.`,
      { requestedEmployeeCode: `Employee ID ${requestedCode} is already in use` }
    );
  }
  if (existingCodeReg) {
    throw new HttpError(
      409,
      `Employee ID ${requestedCode} is already reserved in a pending registration (${existingCodeReg.referenceNo}). Please choose a unique Employee ID.`,
      { requestedEmployeeCode: `Employee ID ${requestedCode} is already pending approval` }
    );
  }

  const stored = await saveUploadedFile(photo, { folder: "photos/registrations", allowed: ALLOWED_IMAGE_TYPES });

  try {
    const sessionUser = await getSessionUser();
    const registration = await db.$transaction(async (tx) => {
    const created = await tx.employeeRegistration.create({
      data: {
        referenceNo: randomReference("REG"),
        fullName: data.fullName,
        guardianRelation: data.guardianRelation,
        fatherName: data.fatherName,
        dateOfBirth: data.dateOfBirth,
        gender: data.gender,
        mobile,
        altMobile: data.altMobile,
        email: data.email,
        bloodGroup: data.bloodGroup,
        maritalStatus: data.maritalStatus,
        currentAddress: address.presentLine || data.currentAddress,
        permanentAddress: address.permanentLine || data.permanentAddress,
        state: address.present.state || data.state,
        district: address.present.district || data.district,
        pincode: address.present.pincode || data.pincode,
        photoPath: stored.relativePath,
        departmentId: assignment.departmentId,
        sectionId: assignment.sectionId,
        subsectionId: assignment.subsectionId,
        floorId: assignment.floorId,
        designationId: data.designationId,
        locationId: assignment.storeId ?? data.locationId,
        employmentTypeId: data.employmentTypeId,
        reportingManagerId: data.reportingManagerId,
        joiningDate: data.joiningDate,
        assignedFloor: data.assignedFloor,
        requestedEmployeeCode: requestedCode || null,
        highestQualification: data.highestQualification,
        educationDetails: data.educationDetails,
        previousCompany: data.previousCompany,
        previousExperience: data.previousExperience,
        totalExperience: data.totalExperience,
        skills: data.skills,
        emergencyContactName: data.emergencyContactName,
        emergencyContactPhone: data.emergencyContactPhone,
        emergencyContactRelation: data.emergencyContactRelation,
        bankName: data.bankName,
        accountHolderName: data.accountHolderName,
        accountNumber: data.accountNumber ? encryptSecret(data.accountNumber) : null,
        ifscCode: data.ifscCode,
        branch: data.branch,
        aadhaarNumber: data.aadhaarNumber ? encryptSecret(data.aadhaarNumber) : null,
        panNumber: data.panNumber ? encryptSecret(data.panNumber) : null,
        ...address.columns,
        submittedIp: ip,
        statusCode: "PENDING",
      },
      select: { id: true, referenceNo: true, fullName: true, createdAt: true, locationId: true },
    });
    const subject = {
      registrationId: created.id,
      employeeName: created.fullName,
      locationId: created.locationId,
      entity: "employee_registration",
      entityId: created.id,
      ip,
    };
    await recordAuditEvent(
      {
        ...subject,
        eventType: "REGISTRATION_PHOTO_UPLOADED",
        description: `Employee photograph uploaded for ${created.referenceNo}`,
        metadata: { mimeType: photo.type, sizeBytes: photo.size },
      },
      { tx },
    );
    await recordAuditEvent(
      {
        ...subject,
        eventType: "REGISTRATION_SUBMITTED",
        description: `Registration ${created.referenceNo} submitted${sessionUser ? ` by ${sessionUser.name}` : " via public form"}`,
        permission: sessionUser ? "registrations.create" : null,
        updatedData: {
          referenceNo: created.referenceNo,
          fullName: created.fullName,
          mobile: `******${mobile.slice(-4)}`,
          locationId: created.locationId,
          departmentId: assignment.departmentId,
          designationId: data.designationId ?? null,
          requestedEmployeeCode: requestedCode || null,
        },
      },
      { tx },
    );
    return created;
    });

    await Promise.all([
      notifyRoles(HR_ROLES, {
        type: "REGISTRATION",
        title: "New employee registration",
        message: `${registration.fullName} submitted a registration (${registration.referenceNo}).`,
        link: `/dashboard/registrations?status=PENDING`,
      }),
      writeAudit({
        actorId: sessionUser?.id ?? null,
        actorName: sessionUser?.name ?? null,
        actorRole: sessionUser?.roleCode ?? null,
        action: "REGISTRATION_SUBMITTED",
        entity: "employee_registration",
        entityId: registration.id,
        details: `Reference ${registration.referenceNo}`,
        ip,
        skipLedger: true,
      }),
    ]);

    broadcast(
      "REGISTRATION_CREATED",
      { id: registration.id, referenceNo: registration.referenceNo, fullName: registration.fullName },
      registration.locationId,
    );
    broadcast("METRICS_UPDATED", {});

    return json(
      {
        id: registration.id,
        referenceNo: registration.referenceNo,
        status: "PENDING",
        message: "Registration submitted successfully. HR will verify your details.",
      },
      { status: 201 },
    );
  } catch (error) {
    await deleteStoredFile(stored.relativePath).catch(() => undefined);
    throw error;
  }
});

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("registrations.view");
  const url = req.nextUrl;
  const q = url.searchParams.get("q")?.trim();
  const status = url.searchParams.get("status")?.trim();
  const locationId = url.searchParams.get("locationId");
  const departmentId = url.searchParams.get("departmentId");
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
  const pageSize = Math.min(100, Math.max(10, Number(url.searchParams.get("pageSize") ?? 20)));

  const where: DbTypes.EmployeeRegistrationWhereInput = {};
  if (status) where.statusCode = status;
  if (locationId) where.locationId = Number(locationId);
  // A location-scoped user can never widen the filter to another location.
  narrow(where, registrationWhereFor(user));
  if (departmentId) where.departmentId = Number(departmentId);
  if (from || to) {
    where.createdAt = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
    };
  }
  if (q) {
    where.OR = [
      { fullName: { contains: q } },
      { fatherName: { contains: q } },
      { mobile: { contains: q } },
      { referenceNo: { contains: q } },
    ];
  }

  const [rows, total] = await Promise.all([
    db.employeeRegistration.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        referenceNo: true,
        fullName: true,
        guardianRelation: true,
        fatherName: true,
        mobile: true,
        createdAt: true,
        statusCode: true,
        photoPath: true,
        department: { select: { name: true } },
        location: { select: { name: true } },
        designation: { select: { name: true } },
      },
    }),
    db.employeeRegistration.count({ where }),
  ]);

  return json({ rows, total, page, pageSize });
});
