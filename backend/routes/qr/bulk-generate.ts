import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json, HttpError, clientIp } from "../../lib/http";
import { employeeWhereFor, assertEmployeeInScope } from "../../lib/scope";
import { createQrToken } from "../../lib/qr";
import { logActivity, writeAudit } from "../../lib/audit";

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("qr.manage");
  const p = req.nextUrl.searchParams;
  const q = p.get("q")?.trim();
  const departmentId = p.get("departmentId");
  const locationId = p.get("locationId");
  const statusCode = p.get("statusCode");

  const where: Record<string, unknown> = { ...employeeWhereFor(user) };
  if (departmentId) where.departmentId = Number(departmentId);
  if (locationId) where.locationId = Number(locationId);
  if (statusCode) where.statusCode = statusCode;
  if (q) {
    where.OR = [
      { employeeCode: { contains: q } },
      { fullName: { contains: q } },
      { fatherName: { contains: q } },
      { mobile: { contains: q } },
    ];
  }

  const employees = await prisma.employee.findMany({
    where,
    select: { id: true, employeeCode: true, fullName: true, locationId: true },
    take: 1000,
  });

  if (employees.length === 0) {
    throw new HttpError(404, "No employees found matching the criteria");
  }

  const results = [];
  const errors = [];

  for (const emp of employees) {
    try {
      assertEmployeeInScope(user, emp.locationId);
      
      // Check if already has active QR
      const existing = await prisma.employeeQrToken.findFirst({
        where: { employeeId: emp.id, isActive: true },
      });
      
      if (existing) {
        results.push({ employeeId: emp.id, employeeCode: emp.employeeCode, status: "exists", token: existing.token });
        continue;
      }

      const token = await createQrToken(emp.id, user.id);
      await logActivity({ employeeId: emp.id, actorId: user.id, action: "QR_GENERATED_BULK", details: "QR code generated via bulk operation" });
      
      results.push({ employeeId: emp.id, employeeCode: emp.employeeCode, status: "generated", token: token.token });
    } catch (e) {
      errors.push({ employeeId: emp.id, employeeCode: emp.employeeCode, error: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "QR_BULK_GENERATED",
    entity: "employee",
    details: `Bulk QR generation: ${results.filter(r => r.status === "generated").length} generated, ${results.filter(r => r.status === "exists").length} already existed, ${errors.length} errors`,
    ip: clientIp(req),
  });

  return json({
    total: employees.length,
    generated: results.filter(r => r.status === "generated").length,
    existing: results.filter(r => r.status === "exists").length,
    errors: errors.length,
    results,
    errorDetails: errors.length ? errors : undefined,
  });
});