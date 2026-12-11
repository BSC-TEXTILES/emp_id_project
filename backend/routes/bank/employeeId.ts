import { assertEmployeeIdInScope } from "../../lib/scope";
import { requireSection } from "../../lib/section-guard";
import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { encryptSecret, decryptSecret, maskBank } from "../../lib/crypto";

export const GET = handler(async (_req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("bank.view");
  requireSection(user, "salary", "view");
  const params = await ctx.params;
  const employeeId = Number(params.employeeId);
  await assertEmployeeIdInScope(user, employeeId);

  const canViewUnmasked = user.permissions.includes("bank.view_unmasked") || user.roleCode === "SUPER_ADMIN";

  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    include: {
      bankDetail: {
        include: {
          verifiedBy: { select: { id: true, name: true } },
        },
      },
      documents: {
        where: {
          isCurrent: true,
          category: { group: "BANK" },
        },
        include: { category: true },
      },
    },
  });

  if (!employee) throw new HttpError(404, "Employee not found");

  let bank = employee.bankDetail;
  let unmaskedAccount: string | null = null;

  if (bank) {
    if (canViewUnmasked) {
      unmaskedAccount = decryptSecret(bank.accountNumberEncrypted);
    }
  }

  return json({
    employee: {
      id: employee.id,
      employeeCode: employee.employeeCode,
      fullName: employee.fullName,
    },
    bank: bank
      ? (() => {
          const { accountNumberEncrypted: _enc, ...safeBank } = bank;
          return {
            ...safeBank,
            accountNumber: canViewUnmasked ? unmaskedAccount : bank.accountNumberMasked,
            isMasked: !canViewUnmasked,
          };
        })()
      : null,
    documents: employee.documents,
  });
});

export const PUT = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("bank.manage");
  requireSection(user, "salary", "edit");
  const params = await ctx.params;
  const employeeId = Number(params.employeeId);
  await assertEmployeeIdInScope(user, employeeId);

  const body = (await req.json()) as any;
  const { bankName, accountHolderName, accountNumber, ifscCode, branchName, accountType } = body;

  if (!bankName || !accountHolderName || !accountNumber || !ifscCode) {
    throw new HttpError(400, "Bank name, account holder name, account number and IFSC code are required");
  }

  const cleanAccount = accountNumber.trim().replace(/\s+/g, "");
  if (cleanAccount.length < 8 || cleanAccount.length > 30) {
    throw new HttpError(400, "Bank account number must be between 8 and 30 characters");
  }

  const encrypted = encryptSecret(cleanAccount);
  const masked = maskBank(cleanAccount) || "••••••••";

  const updated = await db.employeeBankDetail.upsert({
    where: { employeeId },
    update: {
      bankName: bankName.trim(),
      accountHolderName: accountHolderName.trim(),
      accountNumberEncrypted: encrypted,
      accountNumberMasked: masked,
      ifscCode: ifscCode.toUpperCase().trim(),
      branchName: branchName ? branchName.trim() : null,
      accountType: accountType || "SAVINGS",
      verificationStatus: "PENDING",
      verifiedById: null,
      verifiedAt: null,
    },
    create: {
      employeeId,
      bankName: bankName.trim(),
      accountHolderName: accountHolderName.trim(),
      accountNumberEncrypted: encrypted,
      accountNumberMasked: masked,
      ifscCode: ifscCode.toUpperCase().trim(),
      branchName: branchName ? branchName.trim() : null,
      accountType: accountType || "SAVINGS",
      verificationStatus: "PENDING",
    },
  });

  const { accountNumberEncrypted: _enc, ...safeUpdated } = updated;
  return json(safeUpdated);
});
