import { NextRequest } from "next/server";
import { handler, HttpError, noStore, parseJson, requireApiUser } from "../../../lib/http";
import { emailService } from "../../../lib/email/email-service";
import { recordAuditEvent } from "../../../lib/audit-trail/ledger";

/** Retry a failed email or cancel a queued one. */
export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("email.manage");
  const { id } = await ctx.params;
  const emailId = Number(id);
  if (!Number.isInteger(emailId) || emailId <= 0) throw new HttpError(404, "Email not found");
  const body = await parseJson(req);
  if (body.action === "retry") await emailService.retry(emailId);
  else if (body.action === "cancel") await emailService.cancel(emailId);
  else throw new HttpError(422, "Unknown action");
  await recordAuditEvent({ eventType: "EMAIL_RETRIED", description: `${user.name} ${body.action === "retry" ? "re-queued" : "cancelled"} email #${emailId}`, entity: "email", entityId: emailId }).catch(() => undefined);
  return noStore({ ok: true });
});
