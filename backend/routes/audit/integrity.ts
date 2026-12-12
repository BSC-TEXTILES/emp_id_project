import { NextRequest } from "next/server";
import { handler, json, requireApiUser } from "../../lib/http";
import { verifyChain } from "../../lib/audit-trail/integrity";
import { flushSpool, pendingSpoolCount, recordAuditEvent } from "../../lib/audit-trail/ledger";
import { notifyRoles } from "../../lib/audit";

/**
 * GET /api/audit/integrity — recomputes the whole hash chain. Retries any
 * spooled events first. A failed check raises a security event and alerts.
 */
export const GET = handler(async (_req: NextRequest) => {
  const user = await requireApiUser("audit_trail.manage");
  await flushSpool();
  const report = await verifyChain();
  await recordAuditEvent({
    eventType: report.ok ? "AUDIT_INTEGRITY_VERIFIED" : "AUDIT_TAMPER_DETECTED",
    result: report.ok ? "SUCCESS" : "FAILED",
    description: report.ok
      ? `Audit chain verified: ${report.checked} record(s) intact`
      : `Audit chain verification failed: ${report.problems.length} problem(s), first at event #${report.problems[0]?.eventId}`,
    entity: "audit_chain",
    metadata: { checked: report.checked, problems: report.problems.slice(0, 10) },
  });
  if (!report.ok) {
    await notifyRoles(["SUPER_ADMIN"], {
      type: "SECURITY",
      title: "Audit log tampering detected",
      message: `${report.problems.length} integrity problem(s) found by ${user.name}.`,
      link: "/dashboard/audit",
    });
  }
  return json({ ...report, pendingRetry: await pendingSpoolCount() });
});
