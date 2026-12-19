import { NextRequest, NextResponse } from "next/server";
import { clientIp, handler, HttpError, json, requireApiUser } from "../../lib/http";
import {
  autoDetectMapping,
  buildOrgMasterTemplate,
  commitOrgMasterImport,
  exportOrgMasterWorkbook,
  importBuiltInEmployeePositions,
  listOrgMasterImports,
  ORG_IMPORT_CATEGORIES,
  parseMasterUpload,
  previewOrgMasterImport,
  sanitizeCsvCell,
  type ColumnMapping,
  type OrgImportCategory,
} from "../../lib/org-master-import";
import { query } from "../../database/connection";

const VALID_CATS = new Set<string>(ORG_IMPORT_CATEGORIES.map((c) => c.key));

export const GET = handler(async (req: NextRequest) => {
  await requireApiUser("masters.manage");
  const sp = req.nextUrl.searchParams;

  if (sp.get("history") === "1") {
    return json({ imports: await listOrgMasterImports() });
  }

  if (sp.get("template") === "1") {
    const buf = await buildOrgMasterTemplate();
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="bsc-org-master-template.xlsx"',
      },
    });
  }

  const exp = sp.get("export");
  if (exp === "xlsx") {
    const buf = await exportOrgMasterWorkbook();
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="bsc-org-master-data.xlsx"',
      },
    });
  }

  if (exp === "csv") {
    const [depts, secs, desigs, locs] = await Promise.all([
      query<{ name: string; isActive: number }[]>("SELECT name, isActive FROM departments ORDER BY name"),
      query<{ name: string; isActive: number }[]>("SELECT name, isActive FROM employee_sections ORDER BY name"),
      query<{ name: string; isActive: number }[]>("SELECT name, isActive FROM designations ORDER BY name"),
      query<{ name: string; code: string; isActive: number }[]>("SELECT name, code, isActive FROM locations ORDER BY name"),
    ]);
    const lines = [
      ["Category", "Name", "Code", "Status"].map(sanitizeCsvCell).join(","),
      ...depts.map((d) => ["Department", d.name, "", d.isActive ? "Active" : "Inactive"].map(sanitizeCsvCell).join(",")),
      ...secs.map((s) => ["Section", s.name, "", s.isActive ? "Active" : "Inactive"].map(sanitizeCsvCell).join(",")),
      ...desigs.map((d) => ["Designation", d.name, "", d.isActive ? "Active" : "Inactive"].map(sanitizeCsvCell).join(",")),
      ...locs.map((l) => ["Location", l.name, l.code, l.isActive ? "Active" : "Inactive"].map(sanitizeCsvCell).join(",")),
    ];
    return new NextResponse(lines.join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="bsc-org-master-data.csv"',
      },
    });
  }

  return json({ categories: ORG_IMPORT_CATEGORIES });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("masters.manage");
  const contentType = req.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) throw new HttpError(422, "Select a CSV or Excel file to upload");
    if (file.size > 15 * 1024 * 1024) throw new HttpError(413, "File must be 15 MB or smaller");

    const categoryRaw = String(formData.get("category") ?? "all");
    if (!VALID_CATS.has(categoryRaw)) throw new HttpError(422, "Invalid import category");
    const category = categoryRaw as OrgImportCategory;

    const buffer = Buffer.from(await file.arrayBuffer());
    const sheets = await parseMasterUpload(buffer, file.name);
    const sheetIndex = Math.max(0, Math.min(sheets.length - 1, Number(formData.get("sheetIndex") ?? 0) || 0));
    const activeSheet = sheets[sheetIndex];

    const mappingRaw = formData.get("mapping");
    const mapping: ColumnMapping =
      typeof mappingRaw === "string" && mappingRaw.trim()
        ? JSON.parse(mappingRaw)
        : autoDetectMapping(activeSheet.headers);

    const preview = await previewOrgMasterImport(activeSheet.rows, category, mapping);
    return json({
      fileName: file.name,
      fileSize: file.size,
      sheets: sheets.map((s) => ({ name: s.name, rowCount: s.rows.length, headers: s.headers })),
      sheetIndex,
      mapping,
      preview,
    });
  }

  const body = await req.json().catch(() => null);
  if (body?.action === "seedPositions") {
    const result = await importBuiltInEmployeePositions(user, clientIp(req));
    return json(result, { status: 201 });
  }
  if (!body || body.action !== "commit" || !Array.isArray(body.rows) || typeof body.fileName !== "string") {
    throw new HttpError(422, "Invalid import confirmation payload");
  }
  const categoryRaw = String(body.category ?? "all");
  if (!VALID_CATS.has(categoryRaw)) throw new HttpError(422, "Invalid import category");

  const result = await commitOrgMasterImport(user, body.fileName, categoryRaw as OrgImportCategory, body.rows, clientIp(req));
  return json(result, { status: 201 });
});
