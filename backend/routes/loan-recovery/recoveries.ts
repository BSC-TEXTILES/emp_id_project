import { z } from "zod";
import { handler, json, requireApiUser, parseJson } from "../../lib/http";
import { ensureDbSynced } from "../../lib/db";
import { recordManualRecovery, recoveriesForPeriod } from "../../lib/loans/recovery/queries";
import { todayIst } from "../../lib/loans/recovery/common";
import { parseMoney, calendarDate } from "../../lib/loans/accounting";
import { PERM, intParam, ip, portfolioFilters } from "./_shared";

const STATUSES = ["PAID", "PARTIAL", "ADVANCE", "MISSED", "CLOSED", "NO_DUE"];

export const GET = handler(async (req) => {
  const user = await requireApiUser(PERM.view);
  await ensureDbSynced().catch(() => undefined);
  const today = todayIst();
  const status = req.nextUrl.searchParams.get("status");
  return json(
    await recoveriesForPeriod(user, {
      ...portfolioFilters(req, user),
      year: intParam(req, "year", { min: 2000, max: 2100 }) ?? Number(today.slice(0, 4)),
      month: intParam(req, "month", { min: 1, max: 12 }) ?? Number(today.slice(5, 7)),
      status: status && STATUSES.includes(status) ? status : null,
    }),
  );
});

const money = z
  .union([z.string(), z.number()])
  .transform((v, ctx) => {
    const text = typeof v === "number" ? String(v) : v.trim();
    if (text === "") return null;
    try {
      return parseMoney(text);
    } catch (error) {
      ctx.addIssue({ code: "custom", message: (error as Error).message });
      return z.NEVER;
    }
  })
  .nullable()
  .optional();

const schema = z.object({
  loanId: z.coerce.number().int().positive(),
  total: money,
  principal: money,
  interest: money,
  date: z.string().refine((v) => {
    try {
      calendarDate(v);
      return true;
    } catch {
      return false;
    }
  }, "Use a valid date (YYYY-MM-DD)"),
  paymentMode: z.enum(["CASH", "BANK_TRANSFER", "SALARY_DEDUCTION", "UPI", "CHEQUE", "OTHER"]),
  reference: z.string().trim().max(100).optional().nullable(),
  remarks: z.string().trim().max(500).optional().nullable(),
});

export const POST = handler(async (req) => {
  const user = await requireApiUser(PERM.record);
  const input = schema.parse(await parseJson(req));
  const result = await recordManualRecovery(
    user,
    {
      loanId: input.loanId,
      total: input.total ?? null,
      principal: input.principal ?? null,
      interest: input.interest ?? null,
      date: input.date,
      paymentMode: input.paymentMode,
      reference: input.reference ?? null,
      remarks: input.remarks ?? null,
    },
    ip(req),
  );
  return json(result, { status: 201 });
});
