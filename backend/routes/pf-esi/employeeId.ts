import { assertEmployeeIdInScope } from "../../lib/scope";
import { requireSection } from "../../lib/section-guard";
import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";

export const GET = handler(async (_req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("pf_esi.view");
  requireSection(user, "salary", "view");
  const params = await ctx.params;
  const employeeId = Number(params.employeeId);
  await assertEmployeeIdInScope(user, employeeId);

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    include: {
      pfDetail: true,
      esiDetail: true,
      documents: {
        where: {
          isCurrent: true,
          category: { group: "PF_ESI" },
        },
        include: { category: true },
      },
    },
  });

  if (!employee) throw new HttpError(404, "Employee not found");

  return json({
    employee: {
      id: employee.id,
      employeeCode: employee.employeeCode,
      fullName: employee.fullName,
      joiningDate: employee.joiningDate,
    },
    pf: employee.pfDetail,
    esi: employee.esiDetail,
    documents: employee.documents,
  });
});

export const PUT = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("pf_esi.manage");
  requireSection(user, "salary", "edit");
  const params = await ctx.params;
  const employeeId = Number(params.employeeId);
  await assertEmployeeIdInScope(user, employeeId);

  const body = (await req.json()) as any;
  const { pf, esi } = body;

  let updatedPf = null;
  let updatedEsi = null;

  if (pf) {
    updatedPf = await prisma.employeePfDetail.upsert({
      where: { employeeId },
      update: {
        uanNumber: pf.uanNumber || null,
        pfMemberId: pf.pfMemberId || null,
        registrationDate: pf.registrationDate ? new Date(pf.registrationDate) : undefined,
        employeeContributionRate: pf.employeeContributionRate ? Number(pf.employeeContributionRate) : 12.0,
        employerContributionRate: pf.employerContributionRate ? Number(pf.employerContributionRate) : 12.0,
        nominationStatus: pf.nominationStatus || "PENDING",
        nomineeName: pf.nomineeName || null,
        nomineeRelation: pf.nomineeRelation || null,
        verificationStatus: pf.verificationStatus || "PENDING",
        verifiedById: pf.verificationStatus === "VERIFIED" ? user.id : undefined,
        verifiedAt: pf.verificationStatus === "VERIFIED" ? new Date() : undefined,
        remarks: pf.remarks || null,
      },
      create: {
        employeeId,
        uanNumber: pf.uanNumber || null,
        pfMemberId: pf.pfMemberId || null,
        registrationDate: pf.registrationDate ? new Date(pf.registrationDate) : null,
        employeeContributionRate: pf.employeeContributionRate ? Number(pf.employeeContributionRate) : 12.0,
        employerContributionRate: pf.employerContributionRate ? Number(pf.employerContributionRate) : 12.0,
        nominationStatus: pf.nominationStatus || "PENDING",
        nomineeName: pf.nomineeName || null,
        nomineeRelation: pf.nomineeRelation || null,
        verificationStatus: pf.verificationStatus || "PENDING",
        verifiedById: pf.verificationStatus === "VERIFIED" ? user.id : null,
        verifiedAt: pf.verificationStatus === "VERIFIED" ? new Date() : null,
        remarks: pf.remarks || null,
      },
    });
  }

  if (esi) {
    updatedEsi = await prisma.employeeEsiDetail.upsert({
      where: { employeeId },
      update: {
        esicNumber: esi.esicNumber || null,
        registrationDate: esi.registrationDate ? new Date(esi.registrationDate) : undefined,
        isEligible: esi.isEligible !== undefined ? !!esi.isEligible : true,
        employeeContributionRate: esi.employeeContributionRate ? Number(esi.employeeContributionRate) : 0.75,
        employerContributionRate: esi.employerContributionRate ? Number(esi.employerContributionRate) : 3.25,
        dispensary: esi.dispensary || null,
        verificationStatus: esi.verificationStatus || "PENDING",
        verifiedById: esi.verificationStatus === "VERIFIED" ? user.id : undefined,
        verifiedAt: esi.verificationStatus === "VERIFIED" ? new Date() : undefined,
        remarks: esi.remarks || null,
      },
      create: {
        employeeId,
        esicNumber: esi.esicNumber || null,
        registrationDate: esi.registrationDate ? new Date(esi.registrationDate) : null,
        isEligible: esi.isEligible !== undefined ? !!esi.isEligible : true,
        employeeContributionRate: esi.employeeContributionRate ? Number(esi.employeeContributionRate) : 0.75,
        employerContributionRate: esi.employerContributionRate ? Number(esi.employerContributionRate) : 3.25,
        dispensary: esi.dispensary || null,
        verificationStatus: esi.verificationStatus || "PENDING",
        verifiedById: esi.verificationStatus === "VERIFIED" ? user.id : null,
        verifiedAt: esi.verificationStatus === "VERIFIED" ? new Date() : null,
        remarks: esi.remarks || null,
      },
    });
  }

  return json({ pf: updatedPf, esi: updatedEsi });
});
