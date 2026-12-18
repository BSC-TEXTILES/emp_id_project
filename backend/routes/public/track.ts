import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { handler, json, HttpError, clientIp } from "../../lib/http";
import { rateLimit, rateLimitKey } from "../../lib/rate-limit";

/**
 * Employee codes are sequential and guessable, so a lookup by employee code
 * must not reveal who the person is: the name is reduced to initials and the
 * placement is withheld. Random tracking numbers (REG-…, APP-…) identify the
 * holder of that number, so those lookups return the full summary.
 */
function maskName(name: string | null | undefined): string | null {
  if (!name) return null;
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => `${part[0]!.toUpperCase()}.`)
    .join(" ");
}

export const GET = handler(async (req: NextRequest) => {
  const ip = clientIp(req);
  const limit = rateLimit(rateLimitKey("public-track", ip), 30, 60_000);
  if (!limit.ok) {
    throw new HttpError(429, "Too many tracking requests. Please wait a minute and try again.");
  }

  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length < 3 || q.length > 60) {
    throw new HttpError(422, "Enter a valid Employee ID or Tracking ID (at least 3 characters).");
  }

  // 1. Search Employee Registration by referenceNo or requestedEmployeeCode
  const reg = await db.employeeRegistration.findFirst({
    where: {
      OR: [
        { referenceNo: q },
        { requestedEmployeeCode: q },
      ],
    },
    include: {
      location: { select: { name: true, code: true } },
      department: { select: { name: true } },
      approvedEmployee: { select: { employeeCode: true, statusCode: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  if (reg) {
    const byReference = reg.referenceNo === q;
    return json({
      found: true,
      result: {
        type: "Employee Registration",
        trackingId: byReference ? reg.referenceNo : null,
        employeeCode: reg.approvedEmployee?.employeeCode || reg.requestedEmployeeCode || null,
        applicantName: byReference ? reg.fullName : maskName(reg.fullName),
        location: byReference ? (reg.location?.name ?? null) : null,
        department: byReference ? (reg.department?.name ?? null) : null,
        status: reg.statusCode,
        remarks: null,
        submittedAt: reg.createdAt,
        reviewedAt: reg.reviewedAt,
      },
    });
  }

  // 2. Search approved Employee directly by employeeCode
  const emp = await db.employee.findFirst({
    where: { employeeCode: q },
    include: {
      location: { select: { name: true } },
      department: { select: { name: true } },
      registration: { select: { referenceNo: true, createdAt: true, reviewedAt: true } },
    },
  });

  if (emp) {
    return json({
      found: true,
      result: {
        type: "Employee Record",
        trackingId: emp.employeeCode,
        employeeCode: emp.employeeCode,
        applicantName: maskName(emp.fullName),
        location: null,
        department: null,
        status: emp.statusCode,
        remarks: null,
        submittedAt: emp.registration?.createdAt ?? emp.createdAt,
        reviewedAt: emp.registration?.reviewedAt ?? null,
      },
    });
  }

  // 3. Search Job Application by applicationNo
  const jobApp = await db.jobApplication.findFirst({
    where: { applicationNo: q },
    include: {
      preferredLocation: { select: { name: true } },
    },
  });

  if (jobApp) {
    return json({
      found: true,
      result: {
        type: "Job Application",
        trackingId: jobApp.applicationNo,
        employeeCode: null,
        applicantName: jobApp.fullName,
        location: jobApp.preferredLocation?.name ?? null,
        department: jobApp.applyingPosition,
        status: jobApp.status,
        remarks: null,
        submittedAt: jobApp.createdAt,
        reviewedAt: null,
      },
    });
  }

  return json({
    found: false,
    message: "No application or employee found for that Tracking ID or Employee ID.",
  });
});
