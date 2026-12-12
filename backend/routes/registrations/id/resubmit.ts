import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "../../../lib/db";
import { handler, HttpError, json, parseJson, requireApiUser, clientIp } from "../../../lib/http";
import { can } from "../../../lib/auth";
import { assertRegistrationInScope } from "../../../lib/scope";
import { registrationSchema } from "../../../lib/validation";
import { recordAuditEvent } from "../../../lib/audit-trail/ledger";
import { notifyRoles, HR_ROLES, writeAudit } from "../../../lib/audit";
import { broadcast } from "../../../lib/realtime";

/** Fields that may be corrected after HR sends a registration back. */
const correctableSchema = registrationSchema
  .pick({
    fullName: true,
    guardianRelation: true,
    fatherName: true,
    dateOfBirth: true,
    gender: true,
    mobile: true,
    altMobile: true,
    email: true,
    bloodGroup: true,
    maritalStatus: true,
    currentAddress: true,
    permanentAddress: true,
    emergencyContactName: true,
    emergencyContactPhone: true,
    emergencyContactRelation: true,
    highestQualification: true,
  })
  .partial();

const bodySchema = z.object({
  changes: z.record(z.string(), z.unknown()).default({}),
  remarks: z.string().trim().max(500).optional(),
});

const sameValue = (a: unknown, b: unknown) => {
  const norm = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null || v === "" ? null : String(v));
  return norm(a) === norm(b);
};

/**
 * Applies corrections to a registration HR sent back (CORRECTION_REQUESTED) and
 * returns it to the HR queue. The edit, its before/after values and the
 * resubmission are recorded in one transaction.
 */
export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser();
  if (!can(user, "registrations.create") && !can(user, "registrations.review")) {
    throw new HttpError(403, "You do not have permission to correct registrations");
  }
  const { id } = await ctx.params;
  const registrationId = Number(id);
  if (!Number.isInteger(registrationId) || registrationId <= 0) throw new HttpError(422, "Invalid registration ID");
  await assertRegistrationInScope(user, registrationId);

  const body = bodySchema.parse(await parseJson(req));
  const changes = correctableSchema.parse(body.changes);
  if (changes.mobile) changes.mobile = changes.mobile.replace(/^\+91[-\s]?/, "");
  const ip = clientIp(req);

  const result = await db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ statusCode: string }[]>`
      SELECT statusCode FROM employee_registrations WHERE id = ${registrationId} FOR UPDATE
    `;
    if (!locked[0]) throw new HttpError(404, "Registration not found");
    if (locked[0].statusCode !== "CORRECTION_REQUESTED") {
      throw new HttpError(409, "Only registrations sent back for correction can be updated and resubmitted");
    }
    const current = (await tx.employeeRegistration.findUniqueOrThrow({ where: { id: registrationId } })) as unknown as Record<
      string,
      unknown
    >;

    if (changes.mobile && !sameValue(changes.mobile, current.mobile)) {
      const clash = await tx.employee.findFirst({ where: { mobile: changes.mobile }, select: { id: true } });
      if (clash) throw new HttpError(409, "An employee with this mobile number already exists");
    }

    const previousData: Record<string, unknown> = {};
    const updatedData: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined || sameValue(value, current[key])) continue;
      previousData[key] = current[key] ?? null;
      updatedData[key] = value;
    }

    await tx.employeeRegistration.update({
      where: { id: registrationId },
      data: { ...(updatedData as Record<string, never>), statusCode: "PENDING" },
    });

    const subject = {
      registrationId,
      employeeName: String(updatedData.fullName ?? current.fullName),
      locationId: (current.locationId as number | null) ?? null,
      entity: "employee_registration",
      entityId: registrationId,
      ip,
    };
    if (Object.keys(updatedData).length) {
      await recordAuditEvent(
        {
          ...subject,
          eventType: "REGISTRATION_UPDATED",
          description: `Corrected ${Object.keys(updatedData).length} field(s): ${Object.keys(updatedData).join(", ")}`,
          permission: "registrations.create",
          previousData,
          updatedData,
          remarks: body.remarks ?? null,
        },
        { tx },
      );
    }
    await recordAuditEvent(
      {
        ...subject,
        eventType: "REGISTRATION_RESUBMITTED",
        description: `Registration ${String(current.referenceNo)} resubmitted to HR`,
        permission: "registrations.create",
        previousData: { status: "CORRECTION_REQUESTED" },
        updatedData: { status: "PENDING" },
        remarks: body.remarks ?? null,
      },
      { tx },
    );
    return {
      referenceNo: String(current.referenceNo),
      fullName: subject.employeeName,
      locationId: subject.locationId,
      changed: Object.keys(updatedData),
    };
  });

  await Promise.all([
    notifyRoles(
      HR_ROLES,
      {
        type: "REGISTRATION",
        title: "Registration resubmitted",
        message: `${result.fullName} (${result.referenceNo}) was corrected and resubmitted by ${user.name}.`,
        link: `/dashboard/registrations?status=PENDING`,
      },
      user.id,
    ),
    writeAudit({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.roleCode,
      action: "REGISTRATION_RESUBMITTED",
      entity: "employee_registration",
      entityId: registrationId,
      details: `Resubmitted after correction (${result.changed.join(", ") || "no field changes"})`,
      ip,
      skipLedger: true,
    }),
  ]);
  broadcast(
    "REGISTRATION_STATUS_CHANGED",
    { id: registrationId, referenceNo: result.referenceNo, status: "PENDING" },
    result.locationId,
  );
  broadcast("METRICS_UPDATED", {});

  return json({ ok: true, status: "PENDING", changed: result.changed });
});
