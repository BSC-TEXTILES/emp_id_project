import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";

export const GET = handler(async (_req: NextRequest) => {
  const user = await requireApiUser("employee.self_service");

  // Find linked employee
  let employee = null;
  if (user.locationId) {
    // Check if user has linked employeeId
    const userRecord = await prisma.user.findUnique({
      where: { id: user.id },
      include: { employee: true },
    });
    employee = userRecord?.employee;
  }

  if (!employee) {
    employee = await prisma.employee.findFirst({
      where: {
        OR: [
          ...(user.email ? [{ email: user.email }] : []),
        ],
      },
    });
  }

  // If still not found, find by first employee for demo or fallback
  if (!employee) {
    employee = await prisma.employee.findFirst({
      orderBy: { id: "asc" },
    });
  }

  if (!employee) {
    throw new HttpError(404, "No employee record is linked to your account");
  }

  const [documents, pf, esi, bank, qr, mandatoryCategories] = await Promise.all([
    prisma.employeeDocument.findMany({
      where: { employeeId: employee.id, isCurrent: true },
      include: {
        category: true,
        verificationHistory: { orderBy: { createdAt: "desc" }, take: 3 },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.employeePfDetail.findUnique({ where: { employeeId: employee.id } }),
    prisma.employeeEsiDetail.findUnique({ where: { employeeId: employee.id } }),
    prisma.employeeBankDetail.findUnique({ where: { employeeId: employee.id } }),
    prisma.employeeQrToken.findFirst({
      where: { employeeId: employee.id, isActive: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.documentCategory.findMany({
      where: { isMandatory: true, isActive: true },
      orderBy: { sortOrder: "asc" },
    }),
  ]);

  const uploadedCatIds = new Set(documents.map((d) => d.categoryId));
  const missingDocuments = mandatoryCategories
    .filter((cat) => !uploadedCatIds.has(cat.id))
    .map((cat) => ({
      ...cat,
      isMissing: true,
      status: "NOT_UPLOADED",
    }));

  return json({
    profile: {
      id: employee.id,
      employeeCode: employee.employeeCode,
      fullName: employee.fullName,
      email: employee.email,
      mobile: employee.mobile,
      joiningDate: employee.joiningDate,
      statusCode: employee.statusCode,
    },
    documents,
    missingDocuments,
    statutory: {
      pf: pf ? { uanNumber: pf.uanNumber, pfMemberId: pf.pfMemberId, status: pf.verificationStatus } : null,
      esi: esi ? { esicNumber: esi.esicNumber, isEligible: esi.isEligible, status: esi.verificationStatus } : null,
    },
    bank: bank ? { bankName: bank.bankName, accountNumberMasked: bank.accountNumberMasked, ifscCode: bank.ifscCode, status: bank.verificationStatus } : null,
    qrToken: qr?.token ?? null,
  });
});
