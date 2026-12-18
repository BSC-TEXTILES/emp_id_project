import { NextRequest } from "next/server";
import type { DbTypes } from "../database/types";
import { db } from "../lib/db";
import { handler, json, requireApiUser } from "../lib/http";
import { employeeWhereFor } from "../lib/scope";
import { requireSection } from "../lib/section-guard";
import { employeeSearchOr, redactRows, sectionAccess } from "../lib/sections";

/**
 * Bank details list: employees in the caller's scope with a summary of their
 * bank record, in one query (the screen used to request every employee
 * separately). Account numbers are always masked here; the per-employee
 * endpoint unmasks for users holding `bank.view_unmasked`.
 */
export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("bank.view");
  requireSection(user, "salary", "view");

  const p = req.nextUrl.searchParams;
  const q = p.get("q")?.trim();
  const status = p.get("status");
  const page = Math.max(1, Number(p.get("page") ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(p.get("pageSize") ?? 50) || 50));

  const access = sectionAccess(user);
  const where: DbTypes.EmployeeWhereInput = { ...employeeWhereFor(user) };
  if (q) where.OR = employeeSearchOr(q, access);
  if (status === "MISSING") where.bankDetail = { is: null };
  else if (status === "PENDING" || status === "VERIFIED" || status === "REJECTED") where.bankDetail = { is: { verificationStatus: status } };

  const [rows, total] = await Promise.all([
    db.employee.findMany({
      where,
      orderBy: { employeeCode: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        mobile: true,
        department: { select: { name: true } },
        location: { select: { name: true } },
        bankDetail: {
          select: {
            id: true,
            bankName: true,
            accountHolderName: true,
            accountNumberMasked: true,
            ifscCode: true,
            branchName: true,
            accountType: true,
            verificationStatus: true,
            passbookDocumentId: true,
            chequeDocumentId: true,
            remarks: true,
            verifiedBy: { select: { name: true } },
          },
        },
      },
    }),
    db.employee.count({ where }),
  ]);

  const out = redactRows(rows, access).map((row) => {
    const bank = row.bankDetail as (Record<string, unknown> & { accountNumberMasked: string | null }) | null;
    if (!bank) return { ...row, bankDetail: null };
    const { accountNumberMasked, ...rest } = bank;
    return { ...row, bankDetail: { ...rest, accountNumber: accountNumberMasked ?? "", isMasked: true } };
  });

  return json({ rows: out, total, page, pageSize });
});
