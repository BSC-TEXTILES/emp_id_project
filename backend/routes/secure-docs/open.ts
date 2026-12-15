import { NextRequest } from "next/server";
import { handler, HttpError, noStore, parseJson, requireApiUser } from "../../lib/http";
import { rateLimit } from "../../lib/rate-limit";
import { secureDocumentService } from "../../lib/secure-docs/service";
import { requestMeta } from "./_shared";

/** Authorises and opens the secure viewer; returns a short-lived token bound to this user. */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!rateLimit(`secure-doc-open:${user.id}`, 60, 60_000).ok) throw new HttpError(429, "Too many documents opened. Please wait a minute.");
  const body = await parseJson(req);
  return noStore(
    await secureDocumentService.open(
      user,
      { shareUid: body.share ? String(body.share) : undefined, documentUid: body.document ? String(body.document) : undefined },
      requestMeta(req),
    ),
  );
});
