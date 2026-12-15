import { NextRequest } from "next/server";
import { handler, HttpError, noStore, parseJson, requireApiUser } from "../../../lib/http";
import { secureDocumentService } from "../../../lib/secure-docs/service";
import { requestMeta } from "../_shared";

/** Revoke, restore or change the expiry / access level of one share. */
export const PATCH = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("secure_docs.share");
  const { id } = await ctx.params;
  const body = await parseJson(req);
  const action = String(body.action ?? "");
  if (!["revoke", "restore", "update"].includes(action)) throw new HttpError(422, "Unknown action");
  let expiresAt: Date | null | undefined;
  if (body.expiresAt !== undefined) {
    expiresAt = body.expiresAt ? new Date(String(body.expiresAt)) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) throw new HttpError(422, "Invalid expiry date");
  }
  return noStore(
    await secureDocumentService.updateShare(
      user,
      id,
      {
        action: action as "revoke" | "restore" | "update",
        reason: body.reason ? String(body.reason) : null,
        expiresAt,
        accessLevel: body.accessLevel !== undefined ? (String(body.accessLevel) as never) : undefined,
      },
      requestMeta(req),
    ),
  );
});
