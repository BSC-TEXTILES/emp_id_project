import { NextRequest } from "next/server";
import { handler, noStore, requireApiUser } from "../../lib/http";
import { secureDocumentService } from "../../lib/secure-docs/service";

/** Every access attempt across all documents, including refused ones. Administrators only. */
export const GET = handler(async (req: NextRequest) => {
  await requireApiUser("secure_docs.manage");
  const p = req.nextUrl.searchParams;
  return noStore(await secureDocumentService.accessLog({ result: p.get("result") ?? undefined, page: Number(p.get("page") ?? 1), pageSize: Number(p.get("pageSize") ?? 50) }));
});
