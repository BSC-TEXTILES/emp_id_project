import { NextRequest } from "next/server";
import { handler, noStore, parseJson, requireApiUser } from "../../../lib/http";
import { secureDocumentService } from "../../../lib/secure-docs/service";
import { parseShareInput, requestMeta } from "../_shared";

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("secure_docs.share");
  const { id } = await ctx.params;
  const body = await parseJson(req);
  return noStore(await secureDocumentService.share(user, id, parseShareInput(body), requestMeta(req)), { status: 201 });
});
