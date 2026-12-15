import { NextRequest } from "next/server";
import { handler, noStore, requireApiUser } from "../../lib/http";
import { secureDocumentService } from "../../lib/secure-docs/service";
import { requestMeta } from "./_shared";

export const GET = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("secure_docs.view");
  const { id } = await ctx.params;
  return noStore(await secureDocumentService.documentDetail(user, id, requestMeta(req)));
});

/** Archives the document: every share is revoked; the file and history are kept. */
export const DELETE = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("secure_docs.archive");
  const { id } = await ctx.params;
  return noStore(await secureDocumentService.archive(user, id, requestMeta(req)));
});
