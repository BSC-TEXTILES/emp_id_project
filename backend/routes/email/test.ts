import { NextRequest } from "next/server";
import { handler, HttpError, noStore, parseJson, requireApiUser } from "../../lib/http";
import { emailService } from "../../lib/email/email-service";
import { isValidEmail } from "../../lib/email/templates";

/** Checks the SMTP connection and queues a test message to the given address. */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("email.manage");
  const body = await parseJson(req);
  const to = String(body.to ?? user.email).trim();
  if (!isValidEmail(to)) throw new HttpError(422, "Enter a valid email address");
  const verify = await emailService.verify();
  const queued = await emailService.enqueue({ template: "TEST", to, toName: user.name, data: {}, relatedEntity: "test", createdById: user.id });
  return noStore({ connection: verify, queuedId: queued?.id ?? null });
});
