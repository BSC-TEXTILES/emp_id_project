import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { can } from "../../lib/auth";
import { requestIp, todayIst } from "../../lib/lunch/common";
import { LUNCH_PERM } from "../../lib/lunch/constants";
import { MAX_FILE_BYTES, importTemplate, listImports, previewImport } from "../../lib/lunch/imports";
import { fileResponse, pageParams, periodParam } from "./_shared";

export const GET = handler(async (req) => {
  const user = await requireApiUser(LUNCH_PERM.view);
  const sp = req.nextUrl.searchParams;
  if (sp.get("template") === "1") {
    if (!can(user, LUNCH_PERM.import)) throw new HttpError(403, "You do not have permission to download the import template");
    const today = todayIst();
    const period = periodParam(sp.get("year"), sp.get("month")) ?? { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
    const buffer = await importTemplate(user, { prefill: sp.get("prefill") === "1", period });
    return fileResponse(buffer, `Lunch-Amount-Template-${period.year}-${String(period.month).padStart(2, "0")}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  }
  return json(await listImports(user, { ...pageParams(req, 20, 100), status: sp.get("status"), q: sp.get("q")?.trim().slice(0, 100) || null }));
});

export const POST = handler(async (req) => {
  const user = await requireApiUser(LUNCH_PERM.import);
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_FILE_BYTES + 64 * 1024) throw new HttpError(413, `The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    // The proxy buffers at most 10 MB of a request body, so an upload just over
    // the limit arrives truncated and cannot be parsed: report the size, not the form.
    if (length > MAX_FILE_BYTES) throw new HttpError(413, `The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`);
    throw new HttpError(400, "Upload the file as a form");
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new HttpError(422, "Choose an Excel (.xlsx, .xls) or .csv file to upload");
  if (file.size > MAX_FILE_BYTES) throw new HttpError(413, `The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`);
  const sheet = form.get("sheet");
  const detail = await previewImport({
    buffer: Buffer.from(await file.arrayBuffer()),
    fileName: file.name.replace(/[\\/]/g, "_").slice(0, 200),
    sheetName: typeof sheet === "string" && sheet.trim() ? sheet.trim().slice(0, 120) : null,
    defaultPeriod: periodParam(form.get("year"), form.get("month")),
    user,
    ip: requestIp(req),
  });
  return json(detail, { status: 201 });
});
