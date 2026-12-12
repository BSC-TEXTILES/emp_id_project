import { NextRequest } from "next/server";
import { handler, json, requireApiUser } from "../../lib/http";
import { getSummary } from "../../lib/audit-trail/queries";
import { pendingSpoolCount } from "../../lib/audit-trail/ledger";
import { can } from "../../lib/auth";

/** GET /api/audit/summary — dashboard counts computed from the ledger and live registration queue. */
export const GET = handler(async (_req: NextRequest) => {
  const user = await requireApiUser("audit_trail.view");
  const summary = await getSummary(user);
  return json({
    ...summary,
    // Events waiting in the on-disk retry spool (should be 0).
    pendingRetry: can(user, "audit_trail.manage") ? await pendingSpoolCount() : undefined,
    generatedAt: new Date().toISOString(),
  });
});
