import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { handler, json, requireApiUser } from "../../lib/http";
import { employeeWhereFor } from "../../lib/scope";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("dashboard.view");
  const p = req.nextUrl.searchParams;
  const range = p.get("range") || "all";
  const from = p.get("from");
  const to = p.get("to");
  const locationId = p.get("locationId");
  const departmentId = p.get("departmentId");
  const designationId = p.get("designationId");
  const statusCode = p.get("statusCode");

  const now = new Date();
  let startDate: Date | undefined;
  let endDate: Date | undefined;

  if (range === "today") {
    startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  } else if (range === "yesterday") {
    const y = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    startDate = new Date(y.getFullYear(), y.getMonth(), y.getDate());
    endDate = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999);
  } else if (range === "7days") {
    startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    endDate = now;
  } else if (range === "30days") {
    startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    endDate = now;
  } else if (from || to) {
    if (from) startDate = new Date(from);
    if (to) endDate = new Date(`${to}T23:59:59.999Z`);
  }

  const employeeScope = employeeWhereFor(user);
  const employeeWhere: any = { ...employeeScope };
  if (locationId) employeeWhere.locationId = Number(locationId);
  if (departmentId) employeeWhere.departmentId = Number(departmentId);
  if (designationId) employeeWhere.designationId = Number(designationId);
  if (statusCode) employeeWhere.statusCode = statusCode;

  const dateFilter: any = {};
  if (startDate || endDate) {
    dateFilter.createdAt = {
      ...(startDate ? { gte: startDate } : {}),
      ...(endDate ? { lte: endDate } : {}),
    };
  }

  const totalEmployees = await prisma.employee.count({ where: employeeWhere });

  const mandatoryCategories = await prisma.documentCategory.findMany({
    where: { isMandatory: true, isActive: true },
    select: { id: true },
  });
  const mandatoryCount = mandatoryCategories.length;

  const documentWhere: any = {
    isCurrent: true,
    ...(employeeWhere.locationId || employeeWhere.departmentId
      ? { employee: employeeWhere }
      : {}),
    ...(startDate || endDate
      ? {
          createdAt: {
            ...(startDate ? { gte: startDate } : {}),
            ...(endDate ? { lte: endDate } : {}),
          },
        }
      : {}),
  };

  const [
    pendingVerificationDocs,
    rejectedDocs,
    verifiedDocs,
    pfCompleted,
    esiCompleted,
    bankVerified,
    jobAppsReceived,
    newEmployeesRegistered,
    qrCodesGenerated,
  ] = await Promise.all([
    prisma.employeeDocument.count({
      where: { ...documentWhere, verificationStatus: "PENDING" },
    }),
    prisma.employeeDocument.count({
      where: { ...documentWhere, verificationStatus: "REJECTED" },
    }),
    prisma.employeeDocument.count({
      where: { ...documentWhere, verificationStatus: "VERIFIED" },
    }),
    prisma.employeePfDetail.count({
      where: {
        verificationStatus: "VERIFIED",
        ...(employeeWhere.locationId || employeeWhere.departmentId ? { employee: employeeWhere } : {}),
      },
    }),
    prisma.employeeEsiDetail.count({
      where: {
        verificationStatus: "VERIFIED",
        ...(employeeWhere.locationId || employeeWhere.departmentId ? { employee: employeeWhere } : {}),
      },
    }),
    prisma.employeeBankDetail.count({
      where: {
        verificationStatus: "VERIFIED",
        ...(employeeWhere.locationId || employeeWhere.departmentId ? { employee: employeeWhere } : {}),
      },
    }),
    prisma.jobApplication.count({
      where: {
        ...(startDate || endDate ? dateFilter : {}),
        ...(locationId ? { preferredLocationId: Number(locationId) } : {}),
      },
    }),
    prisma.employee.count({
      where: {
        ...employeeWhere,
        ...(startDate || endDate ? dateFilter : {}),
      },
    }),
    prisma.employeeQrToken.count({
      where: {
        isActive: true,
        ...(startDate || endDate ? dateFilter : {}),
        ...(employeeWhere.locationId || employeeWhere.departmentId ? { employee: employeeWhere } : {}),
      },
    }),
  ]);

  const employeesWithDocs = await prisma.employee.findMany({
    where: employeeWhere,
    select: {
      id: true,
      documents: {
        where: {
          isCurrent: true,
          verificationStatus: { in: ["PENDING", "VERIFIED"] },
          category: { isMandatory: true },
        },
        select: { categoryId: true },
      },
    },
    take: 1000,
  });

  let employeesWithCompleteDocs = 0;
  let employeesWithMissingDocs = 0;

  for (const emp of employeesWithDocs) {
    const distinctUploadedMandatory = new Set(emp.documents.map((d: any) => d.categoryId)).size;
    if (mandatoryCount > 0 && distinctUploadedMandatory >= mandatoryCount) {
      employeesWithCompleteDocs++;
    } else {
      employeesWithMissingDocs++;
    }
  }

  return json({
    totalEmployees,
    employeesWithCompleteDocs,
    employeesWithMissingDocs,
    pendingVerificationDocs,
    rejectedDocs,
    verifiedDocs,
    pfCompleted,
    esiCompleted,
    bankVerified,
    jobAppsReceived,
    newEmployeesRegistered,
    qrCodesGenerated,
  });
});
