import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../../lib/http";
import { assertRegistrationInScope } from "../../../lib/scope";
import { writeAudit, notifyRoles, HR_ROLES } from "../../../lib/audit";
import { broadcast } from "../../../lib/realtime";
import { z } from "zod";

const reconsiderSchema = z.object({
  reason: z.string().min(3, "Please provide a valid reconsideration reason"),
});

/**
 * Reconsiders and restores a rejected registration back to PENDING verification status.
 * Restricted to authorized HR / Super Admin users.
 */
export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("registrations.review");
  const { id } = await ctx.params;
  const registrationId = Number(id);
  if (!registrationId) throw new HttpError(422, "Invalid registration ID");

  await assertRegistrationInScope(user, registrationId);

  const body = await parseJson(req);
  const { reason } = reconsiderSchema.parse(body);

  const registration = await prisma.employeeRegistration.findUnique({
    where: { id: registrationId },
    select: {
      id: true,
      referenceNo: true,
      fullName: true,
      statusCode: true,
      hrRemarks: true,
      locationId: true,
    },
  });

  if (!registration) throw new HttpError(404, "Registration not found");
  if (registration.statusCode !== "REJECTED") {
    throw new HttpError(400, "Only rejected records can be reconsidered and restored");
  }

  const updatedRemarks = `[Restored on ${new Date().toLocaleDateString("en-IN")} by ${user.name}]: ${reason}\n\nPrevious Reason: ${registration.hrRemarks || "None"}`;

  await prisma.employeeRegistration.update({
    where: { id: registrationId },
    data: {
      statusCode: "PENDING",
      hrRemarks: updatedRemarks,
      reviewedById: user.id,
      reviewedAt: new Date(),
    },
  });

  const ip = clientIp(req);

  await Promise.all([
    writeAudit({
      actorId: user.id,
      actorName: user.name,
      action: "REGISTRATION_RESTORED",
      entity: "employee_registration",
      entityId: registrationId,
      details: `Reconsidered and restored to pending queue: ${reason}`,
      ip,
    }),
    notifyRoles(
      HR_ROLES,
      {
        type: "REGISTRATION",
        title: "Rejected record restored",
        message: `${registration.fullName} (${registration.referenceNo}) was restored for reconsideration.`,
        link: `/dashboard/registrations?status=PENDING`,
      },
      user.id,
    ),
  ]);

  broadcast("REGISTRATION_STATUS_CHANGED", { id: registrationId, referenceNo: registration.referenceNo, status: "PENDING" }, registration.locationId);
  broadcast("REGISTRATION_RESTORED", { id: registrationId, referenceNo: registration.referenceNo, fullName: registration.fullName }, registration.locationId);
  broadcast("METRICS_UPDATED", {});

  return json({
    ok: true,
    status: "PENDING",
    message: "Record successfully restored to pending verification queue",
  });
});
