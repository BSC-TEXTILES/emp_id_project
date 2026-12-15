import { NextRequest } from "next/server";
import { handler, HttpError, noStore, requireApiUser } from "../lib/http";
import { masterImportService } from "../lib/master-import/service";

/** Import history. */
export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("master_import.view");
  const p = req.nextUrl.searchParams;
  if (p.get("template") === "1") {
    const buffer = await masterImportService.template();
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="employee-master-import-template.xlsx"',
        "Cache-Control": "no-store",
      },
    });
  }
  return noStore(await masterImportService.history(user, { page: Number(p.get("page") ?? 1), pageSize: Number(p.get("pageSize") ?? 20) }));
});

/** Uploads a file and returns the comparison. Nothing is written to employee records yet. */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("master_import.upload");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Choose an Excel (.xlsx) or CSV file");
  return noStore(await masterImportService.preview(user, file), { status: 201 });
});
