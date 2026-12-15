import { NextRequest } from "next/server";
import { handler, noStore, requireApiUser } from "../../lib/http";
import { secureDocumentService } from "../../lib/secure-docs/service";

/** Documents shared with the signed-in user. Any authenticated user; own records only. */
export const GET = handler(async (_req: NextRequest) => {
  const user = await requireApiUser();
  return noStore({ rows: await secureDocumentService.listMine(user) });
});
