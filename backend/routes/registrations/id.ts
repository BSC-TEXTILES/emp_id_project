import { assertRegistrationInScope } from "../../lib/scope";
import { deleteRegistration, parseId, requireDeleteUser } from "../../lib/deletion";
import { broadcast } from "../../lib/realtime";
import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import { reviewRegistrationSchema } from "../../lib/validation";
import { reviewRegistration } from "../../lib/services/registration";
import { decryptSecret, maskAccount, maskAadhaar, maskPan } from "../../lib/crypto";

export const GET = handler(async (_req: NextRequest, ctx) => {
  const user = await requireApiUser("registrations.view");
  const { id } = await ctx.params;
  await assertRegistrationInScope(user, Number(id));
  const registration = await prisma.employeeRegistration.findUnique({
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
      reviewedBy: { select: { name: true } },
      status: true,
    },
  });
  if (!registration) throw new HttpError(404, "Registration not found");

  return json({
    ...registration,
    accountNumberMasked: maskAccount(decryptSecret(registration.accountNumber)),
    aadhaarMasked: maskAadhaar(decryptSecret(registration.aadhaarNumber)),
    panMasked: maskPan(decryptSecret(registration.panNumber)),
    accountNumber: undefined,
    aadhaarNumber: undefined,
    panNumber: undefined,
    photoUrl: registration.photoPath ? `/api/registrations/${registration.id}/photo` : null,
  });
});

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("registrations.review");
  const { id } = await ctx.params;
  await assertRegistrationInScope(user, Number(id));
  const body = await parseJson(req);
  const data = reviewRegistrationSchema.parse(body);
  const result = await reviewRegistration(Number(id), user, data, clientIp(req));
  return json(result);
});

/** Permanently deletes a registration and its uploaded files. An approved employee is not affected. */
export const DELETE = handler(async (req: NextRequest, ctx) => {
  const { id } = await ctx.params;
  const registrationId = parseId(id, "registration");
  const user = await requireDeleteUser(req, "registrations.delete", { entity: "registration", entityId: registrationId });
  await assertRegistrationInScope(user, registrationId);
  const { referenceId } = await deleteRegistration({ registrationId, actor: user, ip: clientIp(req) });
  broadcast("METRICS_UPDATED", {});
  return json({ ok: true, referenceId, message: "Registration deleted permanently" });
});
