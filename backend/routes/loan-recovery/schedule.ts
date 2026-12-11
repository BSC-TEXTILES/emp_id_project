import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { ensureDbSynced } from "../../lib/db";
import { BUCKETS, scheduleBuckets, type Bucket } from "../../lib/loans/recovery/queries";
import { triggerLoanAlertScan } from "../../lib/loans/recovery/notifications";
import { PERM, intParam, portfolioFilters } from "./_shared";

export const GET = handler(async (req) => {
  const user = await requireApiUser(PERM.view);
  await ensureDbSynced().catch(() => undefined);
  triggerLoanAlertScan();
  const bucket = (req.nextUrl.searchParams.get("bucket") ?? "DUE_THIS_MONTH") as Bucket;
  if (!BUCKETS.includes(bucket)) throw new HttpError(422, "Unknown bucket");
  return json(
    await scheduleBuckets(user, {
      ...portfolioFilters(req, user),
      bucket,
      upcomingDays: intParam(req, "days", { min: 1, max: 365 }) ?? 30,
    }),
  );
});
