import { z } from "zod";
import { handler, json, parseJson, requireApiUser, HttpError } from "../../lib/http";
import { can } from "../../lib/auth";
import { requestIp } from "../../lib/lunch/common";
import { LUNCH_PERM } from "../../lib/lunch/constants";
import { commitImport, discardImport, editImportRow, getImportDetail, importErrorReport, importSourceFile, remapImport } from "../../lib/lunch/imports";
import { idParam, fileResponse, pageParams, periodParam } from "./_shared";

const MIME: Record<string, string> = {
  XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  XLS: "application/vnd.ms-excel",
  CSV: "text/csv",
};

export const GET = handler(async (req, ctx) => {
  const user = await requireApiUser(LUNCH_PERM.view);
  const { id } = await ctx.params;
  const importId = idParam(id);
  const sp = req.nextUrl.searchParams;
  if (sp.get("file") === "1") {
    // The original upload: only people who may import lunch sheets can download it.
    if (!can(user, LUNCH_PERM.import)) throw new HttpError(403, "You do not have permission to download uploaded files");
    const f = await importSourceFile(user, importId);
    return fileResponse(f.buffer, f.fileName, MIME[f.format] ?? "application/octet-stream");
  }
  if (sp.get("errors") === "1") {
    if (!can(user, LUNCH_PERM.import) && !can(user, LUNCH_PERM.export)) throw new HttpError(403, "You do not have permission to download import reports");
    const report = await importErrorReport(user, importId);
    return fileResponse(report.buffer, report.fileName, MIME.XLSX);
  }
  return json(await getImportDetail(importId, user, { category: sp.get("category"), ...pageParams(req, 50, 200) }));
});

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("commit"), duplicateMode: z.enum(["SKIP", "UPDATE"]).nullable().optional() }),
  z.object({ action: z.literal("discard") }),
  z.object({
    action: z.literal("remap"),
    mapping: z.record(z.string().max(60), z.string().max(200)).nullable().optional(),
    sheetName: z.string().max(120).nullable().optional(),
    year: z.union([z.number(), z.string()]).nullable().optional(),
    month: z.union([z.number(), z.string()]).nullable().optional(),
  }),
  z.object({
    action: z.literal("editRow"),
    rowNumber: z.coerce.number().int().positive(),
    values: z.record(z.string().max(60), z.union([z.string().max(500), z.number(), z.null()])),
  }),
]);

export const POST = handler(async (req, ctx) => {
  const user = await requireApiUser(LUNCH_PERM.import);
  const { id } = await ctx.params;
  const importId = idParam(id);
  const body = actionSchema.parse(await parseJson(req));
  const ip = requestIp(req);
  switch (body.action) {
    case "commit":
      return json(await commitImport(user, importId, body.duplicateMode ?? null, ip));
    case "discard":
      return json(await discardImport(user, importId, ip));
    case "remap": {
      const mapping = body.mapping ? Object.fromEntries(Object.entries(body.mapping).filter(([, v]) => v)) : null;
      return json(await remapImport(user, importId, { mapping: mapping as never, sheetName: body.sheetName ?? null, defaultPeriod: periodParam(body.year, body.month) }, ip));
    }
    case "editRow":
      return json(await editImportRow(user, importId, body.rowNumber, body.values, ip));
  }
});
