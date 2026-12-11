import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { handler, json, HttpError, clientIp } from "../../lib/http";
import { getSessionUser } from "../../lib/auth";
import { rateLimit, rateLimitKey } from "../../lib/rate-limit";

export const GET = handler(async (req: NextRequest) => {
  const ip = clientIp(req);
  const rl = rateLimit(rateLimitKey("check-id", ip), 30, 60_000);
  if (!rl.ok) {
    throw new HttpError(429, "Too many requests. Please wait a moment and try again.");
  }

  const code = req.nextUrl.searchParams.get("code")?.trim().toUpperCase();
  const excludeId = req.nextUrl.searchParams.get("excludeId");

  if (!code) {
    throw new HttpError(400, "Employee ID code parameter is required");
  }

  if (!/^[A-Z0-9][A-Z0-9-]{1,29}$/.test(code)) {
    return json({
      available: false,
      code,
      message: "Employee ID must contain only uppercase letters, numbers, and hyphens (min 2 characters)",
    });
  }

  const sessionUser = await getSessionUser().catch(() => null);

  const [existingEmployee, existingRegistration] = await Promise.all([
    db.employee.findUnique({
      where: { employeeCode: code },
      select: { id: true, fullName: true },
    }),
    db.employeeRegistration.findFirst({
      where: {
        requestedEmployeeCode: code,
        statusCode: { in: ["PENDING", "CORRECTION_REQUESTED"] },
      },
      select: { id: true, referenceNo: true },
    }),
  ]);

  if (existingEmployee && (!excludeId || existingEmployee.id !== Number(excludeId))) {
    return json({
      available: false,
      code,
      message: sessionUser
        ? `Employee ID ${code} is already assigned to ${existingEmployee.fullName}`
        : `Employee ID ${code} is already assigned`,
    });
  }

  if (existingRegistration) {
    return json({
      available: false,
      code,
      message: sessionUser
        ? `Employee ID ${code} is already reserved in pending registration (${existingRegistration.referenceNo})`
        : `Employee ID ${code} is already reserved in a pending registration`,
    });
  }

  return json({
    available: true,
    code,
    message: `Employee ID ${code} is available`,
  });
});
