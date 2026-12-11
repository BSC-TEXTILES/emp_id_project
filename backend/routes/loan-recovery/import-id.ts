import { z } from "zod";
import { handler, json, requireApiUser, parseJson } from "../../lib/http";
import { ensureDbSynced } from "../../lib/db";
import { can } from "../../lib/auth";
import { HttpError } from "../../lib/http";
import { commitImport, discardImport, getImportDetail, reverseImport } from "../../lib/loans/recovery/import-service";
import { createWorkbook, xlsxResponse } from "../../lib/exports/xlsx";
import { getSettings } from "../../lib/settings";
import { PERM, idParam, ip } from "./_shared";

export const GET = handler(async (req, ctx) => {
  const user = await requireApiUser(PERM.view);
  await ensureDbSynced().catch(() => undefined);
  const { id } = await ctx.params;
  const detail = await getImportDetail(idParam(id), user);
  if (req.nextUrl.searchParams.get("errors") === "1") {
    if (!can(user, PERM.export) && !can(user, PERM.import)) throw new HttpError(403, "You do not have permission to download import reports");
    const settings = await getSettings();
    const rows = (detail.rows as Record<string, unknown>[])
      .filter((r) => r.status === "INVALID" || r.status === "WARNING" || r.status === "DUPLICATE" || (Array.isArray(r.warnings) && r.warnings.length))
      .map((r) => ({
        row: r.sheetRow,
        employeeCode: r.employeeCode,
        employeeName: r.employeeName,
        month: `${r.periodYear}-${String(r.periodMonth).padStart(2, "0")}`,
        amount: r.totalAmount === null || r.totalAmount === undefined ? "" : Number(r.totalAmount) / 100,
        status: r.status,
        errors: (r.errors as string[]).join("; "),
        warnings: (r.warnings as string[]).join("; "),
      }));
    const buffer = await createWorkbook(
      [
        {
          name: "Import issues",
          columns: [
            { header: "Sheet Row", key: "row", width: 10 },
            { header: "Employee ID", key: "employeeCode", width: 16 },
            { header: "Employee Name", key: "employeeName", width: 22 },
            { header: "Month", key: "month", width: 10 },
            { header: "Amount (Rs.)", key: "amount", width: 12 },
            { header: "Status", key: "status", width: 12 },
            { header: "Errors", key: "errors", width: 60 },
            { header: "Warnings", key: "warnings", width: 60 },
          ],
          rows,
        },
      ],
      { title: `Import ${detail.importCode} — validation report`, company: settings.companyName },
    );
    return xlsxResponse(buffer, `${detail.importCode}-issues.xlsx`);
  }
  return json(detail);
});

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("commit") }),
  z.object({ action: z.literal("discard") }),
  z.object({ action: z.literal("reverse"), reason: z.string().trim().min(5, "Enter a reason of at least 5 characters").max(500) }),
]);

export const POST = handler(async (req, ctx) => {
  const { id } = await ctx.params;
  const importId = idParam(id);
  const input = schema.parse(await parseJson(req));
  if (input.action === "reverse") {
    const user = await requireApiUser(PERM.reverse);
    return json(await reverseImport(importId, user, input.reason, ip(req)));
  }
  const user = await requireApiUser(PERM.import);
  if (input.action === "commit") return json(await commitImport(importId, user, ip(req)));
  return json(await discardImport(importId, user, ip(req)));
});
