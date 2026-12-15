import { NextRequest } from "next/server";
import { handler, HttpError, noStore, requireApiUser } from "../lib/http";
import { can } from "../lib/auth";
import { secureDocumentService } from "../lib/secure-docs/service";
import { parseShareInput, requestMeta } from "./secure-docs/_shared";

/** Lists secure documents (all for administrators, own uploads/shares otherwise). */
export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("secure_docs.view");
  const p = req.nextUrl.searchParams;
  return noStore(
    await secureDocumentService.listDocuments(user, {
      search: p.get("search")?.trim() || undefined,
      category: p.get("category") || undefined,
      page: Number(p.get("page") ?? 1),
      pageSize: Number(p.get("pageSize") ?? 20),
      includeArchived: p.get("archived") === "1",
    }),
  );
});

/** Uploads a document and optionally shares it in the same step. */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("secure_docs.upload");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Choose a file to upload");
  const fields: Record<string, string> = {};
  form.forEach((value, name) => {
    if (typeof value === "string") fields[name] = value;
  });
  const meta = requestMeta(req);
  const share = fields.employeeIds ? parseShareInput(fields) : null;
  if (share && share.employeeIds.length && !can(user, "secure_docs.share")) {
    throw new HttpError(403, "You can upload documents but not share them");
  }
  const created = await secureDocumentService.upload(
    user,
    file,
    { title: fields.title ?? "", category: fields.category ?? "OTHER", periodLabel: fields.periodLabel, description: fields.description },
    meta,
  );
  const shared = share && share.employeeIds.length ? await secureDocumentService.share(user, created.uid, share, meta) : null;
  return noStore({ document: created, shares: shared?.shares ?? [] }, { status: 201 });
});
