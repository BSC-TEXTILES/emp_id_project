import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "../../../lib/db";
import { handler, json, requireApiUser, parseJson, clientIp, HttpError } from "../../../lib/http";
import { generateEmployeeCode, reserveManualEmployeeCode } from "../../../lib/employee-code";
import { encryptSecret } from "../../../lib/crypto";
import { getSettings } from "../../../lib/settings";
import { locationWhereFor } from "../../../lib/scope";
import { recordAuditEvent } from "../../../lib/audit-trail/ledger";
import { completeOnboarding } from "../../../lib/services/onboarding";
import { broadcast } from "../../../lib/realtime";

/**
 * POST /api/job-applications/:id/convert — hire a selected candidate.
 * Creates the employee and completes on-boarding in one transaction (QR code,
 * ID card, lifecycle, notifications), exactly as approving a registration does.
 */

const optionalId = z.preprocess((v) => (v === "" || v === null || v === undefined ? undefined : Number(v)), z.number().int().positive().optional());

const schema = z
  .object({
    joiningDate: z.string().trim().optional(),
    /** Older form field name. */
    dateOfJoining: z.string().trim().optional(),
    employeeCode: z.string().trim().max(30).optional(),
    locationId: optionalId,
    departmentId: optionalId,
    designationId: optionalId,
    sectionId: optionalId,
    floorId: optionalId,
    employmentTypeId: optionalId,
    fatherName: z.string().trim().max(120).optional(),
    remarks: z.string().trim().max(500).optional(),
    bankDetails: z
      .object({
        bankName: z.string().trim().max(120).optional().default(""),
        accountHolderName: z.string().trim().max(120).optional().default(""),
        accountNumber: z.string().trim().regex(/^\d{6,20}$/, "Account number must be 6–20 digits"),
        ifscCode: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter a valid IFSC code"),
      })
      .optional(),
    pfEsiDetails: z
      .object({
        uanNumber: z.string().trim().regex(/^(\d{12})?$/, "UAN must be 12 digits").optional().default(""),
        esicNumber: z.string().trim().regex(/^(\d{10,17})?$/, "ESIC number must be 10–17 digits").optional().default(""),
      })
      .optional(),
  })
  .transform((v) => ({ ...v, joiningDate: v.joiningDate || v.dateOfJoining || "" }))
  .refine((v) => !Number.isNaN(new Date(v.joiningDate).getTime()), { message: "Enter the joining date", path: ["joiningDate"] });

export const POST = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("job_applications.manage");
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, "Job application not found");
  const input = schema.parse(await parseJson(req));
  const ip = clientIp(req);
  const settings = await getSettings();

  const result = await db.$transaction(async (tx) => {
    const locked = (await tx.$queryRaw<{ id: number }[]>`SELECT id FROM job_applications WHERE id = ${id} FOR UPDATE`)[0];
    if (!locked) throw new HttpError(404, "Job application not found");
    const app = await tx.jobApplication.findUniqueOrThrow({ where: { id } });
    if (app.convertedEmployeeId) throw new HttpError(409, "This candidate has already been converted to an employee");
    if (app.status === "REJECTED") throw new HttpError(409, "A rejected candidate cannot be hired. Change the status first.");

    const locationId = input.locationId ?? app.preferredLocationId ?? null;
    if (!locationId || !input.departmentId || !input.designationId) {
      throw new HttpError(422, "Choose the store, department and designation", {
        ...(locationId ? {} : { locationId: "Choose the store" }),
        ...(input.departmentId ? {} : { departmentId: "Choose the department" }),
        ...(input.designationId ? {} : { designationId: "Choose the designation" }),
      });
    }
    const location = await tx.location.findFirst({ where: { AND: [{ id: locationId }, locationWhereFor(user)] } });
    if (!location) throw new HttpError(403, "You cannot add employees to this store");

    const mobile = String(app.mobile ?? "").replace(/^\+91[-\s]?/, "");
    if (mobile && (await tx.employee.findFirst({ where: { mobile }, select: { id: true } }))) {
      throw new HttpError(409, "An employee with this mobile number already exists");
    }

    const employeeCode = input.employeeCode
      ? await reserveManualEmployeeCode(tx, input.employeeCode.toUpperCase(), settings.employeeIdPrefix)
      : await generateEmployeeCode(tx, { prefix: settings.employeeIdPrefix, padding: settings.employeeIdPadding, location: location.name || location.code });

    const uan = input.pfEsiDetails?.uanNumber || null;
    const esic = input.pfEsiDetails?.esicNumber || null;
    const employee = await tx.employee.create({
      data: {
        employeeCode,
        fullName: app.fullName,
        fatherName: input.fatherName || "Not provided",
        mobile,
        email: app.email,
        gender: app.gender,
        dateOfBirth: app.dateOfBirth,
        currentAddress: app.address || [app.city, app.state].filter(Boolean).join(", ") || "Address not provided",
        state: app.state,
        district: app.city,
        pincode: app.pincode,
        photoPath: app.photoPath || null,
        highestQualification: app.highestQualification,
        educationDetails: app.educationDetails,
        previousCompany: app.previousCompany,
        totalExperience: app.totalExperience,
        departmentId: input.departmentId,
        designationId: input.designationId,
        sectionId: input.sectionId ?? null,
        floorId: input.floorId ?? null,
        locationId,
        employmentTypeId: input.employmentTypeId ?? null,
        joiningDate: new Date(input.joiningDate),
        statusCode: "ACTIVE",
        bankName: input.bankDetails?.bankName || null,
        accountHolderName: input.bankDetails ? input.bankDetails.accountHolderName || app.fullName : null,
        accountNumberEnc: input.bankDetails ? encryptSecret(input.bankDetails.accountNumber) : null,
        ifscCode: input.bankDetails?.ifscCode || null,
        uanNumber: uan,
        esicNumber: esic,
        createdById: user.id,
      },
    });

    if (app.photoPath) {
      await tx.employeePhoto.create({
        data: {
          employeeId: employee.id,
          filePath: app.photoPath,
          mimeType: app.photoPath.endsWith(".png") ? "image/png" : app.photoPath.endsWith(".webp") ? "image/webp" : "image/jpeg",
          size: 0,
          isPrimary: true,
          uploadedById: user.id,
        },
      });
    }
    if (input.bankDetails) {
      await tx.employeeBankDetail.create({
        data: {
          employeeId: employee.id,
          bankName: input.bankDetails.bankName || "Bank",
          accountHolderName: input.bankDetails.accountHolderName || app.fullName,
          accountNumberEncrypted: encryptSecret(input.bankDetails.accountNumber),
          accountNumberMasked: `****${input.bankDetails.accountNumber.slice(-4)}`,
          ifscCode: input.bankDetails.ifscCode,
          verificationStatus: "PENDING",
          isSalaryAccount: true,
        },
      });
    }
    if (uan) await tx.employeePfDetail.create({ data: { employeeId: employee.id, uanNumber: uan, verificationStatus: "PENDING", nominationStatus: "PENDING" } });
    if (esic) await tx.employeeEsiDetail.create({ data: { employeeId: employee.id, esicNumber: esic, isEligible: true, verificationStatus: "PENDING" } });

    await tx.jobApplication.update({
      where: { id },
      data: { status: "JOINED", convertedEmployeeId: employee.id, convertedAt: new Date(), convertedById: user.id },
    });

    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorName: user.name,
        actorRole: user.roleCode,
        action: "CANDIDATE_HIRED",
        entity: "employee",
        entityId: String(employee.id),
        employeeCode,
        details: `Job application ${app.applicationNo} hired; employee ID ${employeeCode}`,
        ip,
      },
    });
    await recordAuditEvent(
      {
        eventType: "CANDIDATE_APPROVED",
        description: `HR approved candidate ${app.applicationNo}; employee ID ${employeeCode}`,
        actor: { id: user.id, name: user.name, roleCode: user.roleCode, sessionId: user.sessionId },
        permission: "job_applications.manage",
        employeeId: employee.id,
        employeeCode,
        employeeName: employee.fullName,
        locationId,
        entity: "job_application",
        entityId: id,
        previousData: { status: app.status },
        updatedData: { status: "JOINED", employeeCode, employeeId: employee.id },
        remarks: input.remarks ?? null,
        ip,
      },
      { tx },
    );
    const { qrToken } = await completeOnboarding(tx, {
      employee,
      actor: user,
      ip,
      sourceLabel: `job application ${app.applicationNo}`,
      remarks: input.remarks ?? null,
      permission: "job_applications.manage",
    });
    return { employee: { id: employee.id as number, employeeCode, fullName: employee.fullName as string, locationId }, qrToken };
  });

  broadcast("EMPLOYEE_CREATED", { id: result.employee.id, employeeCode: result.employee.employeeCode, fullName: result.employee.fullName, locationId: result.employee.locationId });
  broadcast("METRICS_UPDATED", {});
  return json({ ok: true, employee: result.employee }, { status: 201 });
});
