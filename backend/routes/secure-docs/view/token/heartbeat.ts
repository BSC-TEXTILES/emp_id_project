import { NextRequest } from "next/server";
import { handler, noStore, requireApiUser } from "../../../../lib/http";
import { secureDocumentService } from "../../../../lib/secure-docs/service";
import { requestMeta } from "../../_shared";

/** Viewing-time heartbeat; also closes the session (sendBeacon on page hide). */
export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser();
  const { token } = await ctx.params;
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(await req.text()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  return noStore(await secureDocumentService.heartbeat(user, token, body, requestMeta(req)));
});
