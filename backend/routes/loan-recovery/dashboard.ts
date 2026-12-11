import { handler, json, requireApiUser } from "../../lib/http";
import { ensureDbSynced } from "../../lib/db";
import { dashboardData } from "../../lib/loans/recovery/queries";
import { triggerLoanAlertScan } from "../../lib/loans/recovery/notifications";
import { PERM, intParam, portfolioFilters } from "./_shared";

const SORTS = ["name", "balance", "overdue", "nextDue", "amount"] as const;

export const GET = handler(async (req) => {
  const user = await requireApiUser(PERM.view);
  await ensureDbSynced().catch(() => undefined);
  triggerLoanAlertScan();
  const sp = req.nextUrl.searchParams;
  const sort = SORTS.find((s) => s === sp.get("sort")) ?? "overdue";
  const data = await dashboardData(user, {
    ...portfolioFilters(req, user),
    state: sp.get("state") || null,
    page: intParam(req, "page", { min: 1, max: 100000 }) ?? 1,
    pageSize: intParam(req, "pageSize", { min: 1, max: 200 }) ?? 24,
    sort,
  });
  return json(data);
});
