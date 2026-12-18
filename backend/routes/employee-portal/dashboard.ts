import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { handler, json, requireApiUser } from "../../lib/http";
import { generateQrDataUrl } from "../../lib/qr";
import { profileUrl } from "../../lib/id-card/tokens";

export const GET = handler(async (_req: NextRequest) => {
  const user = await requireApiUser("employee.self_service");

  const includeEmployee = {
    designation: { select: { name: true } },
    department: { select: { name: true } },
    section: { select: { name: true } },
    location: { select: { name: true, code: true } },
  };

  // Find linked employee strictly by user.employeeId or user.email (no cross-employee fallback).
  let employee = null;
  if (user.employeeId) {
    employee = await db.employee.findUnique({
      where: { id: user.employeeId },
      include: includeEmployee,
    });
  } else {
    const userRecord = await db.user.findUnique({
      where: { id: user.id },
      select: { employeeId: true, email: true },
    });
    if (userRecord?.employeeId) {
      employee = await db.employee.findUnique({
        where: { id: userRecord.employeeId },
        include: includeEmployee,
      });
    } else if (userRecord?.email) {
      employee = await db.employee.findFirst({
        where: { email: userRecord.email },
        include: includeEmployee,
      });
    }
  }

  if (!employee) {
    // A login without an employee record is a valid account state, not an
    // error: the portal explains it instead of showing a failed request.
    return json({ data: null, linked: false });
  }

  const [documents, pf, esi, bank, qr, mandatoryCategories] = await Promise.all([
    db.employeeDocument.findMany({
      where: { employeeId: employee.id, isCurrent: true },
      include: {
        category: true,
        verificationHistory: { orderBy: { createdAt: "desc" }, take: 3 },
      },
      orderBy: { updatedAt: "desc" },
    }),
    db.employeePfDetail.findUnique({ where: { employeeId: employee.id } }),
    db.employeeEsiDetail.findUnique({ where: { employeeId: employee.id } }),
    db.employeeBankDetail.findUnique({
      where: { employeeId: employee.id },
      include: { passbookDocument: { select: { id: true } } },
    }),
    db.employeeQrToken.findFirst({
      where: { employeeId: employee.id, isActive: true },
      orderBy: { createdAt: "desc" },
    }),
    db.documentCategory.findMany({
      where: { isMandatory: true, isActive: true },
      orderBy: { sortOrder: "asc" },
    }),
  ]);

  const uploadedCatIds = new Set(documents.map((d) => d.categoryId));
  const missingMandatoryCategories = mandatoryCategories
    .filter((cat) => !uploadedCatIds.has(cat.id))
    .map((cat) => ({
      code: cat.code,
      name: cat.name,
      group: cat.group,
    }));

  const qrCode = qr?.token ? await generateQrDataUrl(profileUrl(qr.token), 240).catch(() => null) : null;

  return json({
    data: {
      employee: {
        id: String(employee.id),
        employeeId: employee.employeeCode,
        name: employee.fullName,
        email: employee.email ?? "",
        phone: employee.mobile ?? "",
        designation: employee.designation?.name ?? "Employee",
        department: employee.department ? { name: employee.department.name } : null,
        section: employee.section ? { name: employee.section.name } : null,
        storeLocation: employee.location ? { name: employee.location.name, code: employee.location.code } : null,
        qrCode,
        photoUrl: employee.photoPath ? `/api/employees/${employee.id}/photo` : null,
      },
      documents: documents.map((d) => ({
        id: String(d.id),
        documentName: d.title,
        category: d.category?.name ?? d.category?.group ?? "Document",
        documentType: d.mimeType,
        fileUrl: `/api/documents/${d.id}/file`,
        verificationStatus: d.verificationStatus,
        version: d.version,
        uploadedAt: d.uploadedAt instanceof Date ? d.uploadedAt.toISOString() : String(d.uploadedAt ?? ""),
        verifiedAt: d.verifiedAt instanceof Date ? d.verifiedAt.toISOString() : d.verifiedAt ?? null,
        rejectionReason: d.rejectionReason ?? d.verificationHistory?.[0]?.remarks ?? null,
      })),
      pfEsi:
        pf || esi
          ? {
              uanNumber: pf?.uanNumber ?? null,
              pfMemberId: pf?.pfMemberId ?? null,
              pfStatus: pf?.verificationStatus ?? null,
              esicNumber: esi?.esicNumber ?? null,
              esiEligibility: Boolean(esi?.isEligible),
              esiStatus: esi?.verificationStatus ?? null,
            }
          : null,
      bankDetail: bank
        ? {
            bankName: bank.bankName,
            accountHolderName: bank.accountHolderName,
            accountNumberMasked: bank.accountNumberMasked,
            ifscCode: bank.ifscCode,
            verificationStatus: bank.verificationStatus,
            passbookDocumentUrl: bank.passbookDocument?.id ? `/api/documents/${bank.passbookDocument.id}/file` : null,
          }
        : null,
      missingMandatoryCategories,
    },
  });
});
