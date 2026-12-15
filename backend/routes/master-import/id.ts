import { NextRequest } from "next/server";
import { can } from "../../lib/auth";
import { handler, HttpError, noStore, parseJson, requireApiUser } from "../../lib/http";
import { masterImportService } from "../../lib/master-import/service";

export const GET = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("master_import.view");
  const { id } = await ctx.params;
  const p = req.nextUrl.searchParams;
  return noStore(
    await masterImportService.detail(user, id, {
      tab: p.get("tab") ?? undefined,
      page: Number(p.get("page") ?? 1),
      pageSize: Number(p.get("pageSize") ?? 50),
      search: p.get("search")?.trim() || undefined,
    }),
  );
});

/**
 * Actions on one import:
 *   correct  { rowId, values }     – HR correction of individual fields (re-validated)
 *   decide   { rowIds, decision }  – approve / skip rows
 *   commit   { confirm: true }     – apply approved rows
 *   rollback { reason }            – restore what the commit changed
 *   discard                         – abandon the preview
 */
export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("master_import.upload");
  const { id } = await ctx.params;
  const body = await parseJson(req);
  switch (body.action) {
    case "correct":
      if (!body.values || typeof body.values !== "object") throw new HttpError(422, "Nothing to correct");
      return noStore(await masterImportService.correctRow(user, id, Number(body.rowId), body.values as Record<string, unknown>));
    case "decide": {
      const decision = String(body.decision);
      if (!["APPROVED", "SKIPPED", "PENDING"].includes(decision)) throw new HttpError(422, "Unknown decision");
      if (decision === "APPROVED" && !can(user, "master_import.commit")) throw new HttpError(403, "You cannot approve import rows");
      return noStore(await masterImportService.decide(user, id, Array.isArray(body.rowIds) ? (body.rowIds as number[]) : [], decision as "APPROVED"));
    }
    case "commit":
      if (!can(user, "master_import.commit")) throw new HttpError(403, "You cannot commit imports");
      if (body.confirm !== true) throw new HttpError(422, "Confirm the import before committing");
      return noStore(await masterImportService.commit(user, id));
    case "rollback":
      if (!can(user, "master_import.rollback")) throw new HttpError(403, "You cannot roll back imports");
      return noStore(await masterImportService.rollback(user, id, String(body.reason ?? "")));
    case "discard":
      return noStore(await masterImportService.discard(user, id));
    default:
      throw new HttpError(422, "Unknown action");
  }
});
