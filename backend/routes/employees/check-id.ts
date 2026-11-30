import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { handler, json, HttpError } from "../../lib/http";

export const GET = handler(async (req: NextRequest) => {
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

  const [existingEmployee, existingRegistration] = await Promise.all([
    prisma.employee.findUnique({
      where: { employeeCode: code },
      select: { id: true, fullName: true },
    }),
    prisma.employeeRegistration.findFirst({
      where: {
        requestedEmployeeCode: code,
        statusCode: { in: ["PENDING", "CORRECTION_REQUESTED"] },
      },
      select: { id: true, fullName: true, referenceNo: true },
    }),
  ]);

  if (existingEmployee && (!excludeId || existingEmployee.id !== Number(excludeId))) {
    return json({
      available: false,
      code,
      message: `Employee ID ${code} is already assigned to ${existingEmployee.fullName}`,
    });
  }

  if (existingRegistration) {
    return json({
      available: false,
      code,
      message: `Employee ID ${code} is already reserved in pending registration (${existingRegistration.referenceNo})`,
    });
  }

  return json({
    available: true,
    code,
    message: `Employee ID ${code} is available`,
  });
});
