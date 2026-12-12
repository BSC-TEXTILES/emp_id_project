import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { handler, requireApiUser, HttpError } from "../../lib/http";
import { employeeWhereFor } from "../../lib/scope";
import { createWorkbook, xlsxResponse } from "../../lib/exports/xlsx";
import { createTablePdf } from "../../lib/exports/pdf";
import { getSettings } from "../../lib/settings";
import { filtersFromQuery, trackDownload } from "../../lib/audit-trail/tracker";

async function salaryExportImpl(req: NextRequest): Promise<Response> {
  const user = await requireApiUser();
  if (
    user.roleCode !== "SUPER_ADMIN" &&
    !user.permissions.includes("salary_docs.export") &&
    !user.permissions.includes("salary_docs.view")
  ) {
    throw new HttpError(403, "Forbidden");
  }

  const sp = req.nextUrl.searchParams;
  const format = (sp.get("format") ?? "xlsx").toLowerCase();
  const monthFilter = sp.get("month")?.trim() ?? "";
  const fyFilter = sp.get("financialYear")?.trim() ?? "";
  const locationId = sp.get("locationId") ? Number(sp.get("locationId")) : null;

  const empWhere = employeeWhereFor(user);
  if (locationId && Number.isInteger(locationId)) empWhere.locationId = locationId;

  const [records, settings] = await Promise.all([
    db.salaryRecord.findMany({
      where: {
        employee: empWhere,
        ...(monthFilter ? { salaryMonth: monthFilter } : {}),
        ...(fyFilter ? { financialYear: fyFilter } : {}),
      },
      include: {
        employee: {
          include: {
            location: { select: { code: true, name: true } },
            designation: { select: { name: true } },
          },
        },
      },
      orderBy: [{ salaryMonth: "desc" }, { employeeCode: "asc" }],
      take: 5000,
    }),
    getSettings(),
  ]);

  const rows = records.map((r) => ({
    employeeCode: r.employeeCode,
    employeeName: r.employee?.fullName ?? "",
    location: r.employee?.location?.code || r.employee?.location?.name || "",
    designation: r.employee?.designation?.name ?? "",
    salaryMonth: r.salaryMonth,
    financialYear: r.financialYear,
    grossSalary: Number(r.grossSalary),
    deductions: Number(r.deductions),
    netSalary: Number(r.netSalary),
    paymentStatus: r.paymentStatus,
    documentationStatus: r.documentationStatus,
    updatedAt: new Date(r.updatedAt).toISOString().slice(0, 10),
  }));

  if (format === "pdf") {
    const columns = [
      { header: "Emp No", width: 14 },
      { header: "Name", width: 22 },
      { header: "Loc", width: 10 },
      { header: "Month", width: 10 },
      { header: "FY", width: 10 },
      { header: "Gross", width: 14 },
      { header: "Ded.", width: 14 },
      { header: "Net Pay", width: 14 },
      { header: "Pay Status", width: 12 },
      { header: "Doc Status", width: 12 },
    ];
    const pdf = await createTablePdf({
      title: "BSC Textiles — Salary Documentation Report",
      subtitle: `${rows.length} record(s)${monthFilter ? ` · Month ${monthFilter}` : ""}${fyFilter ? ` · FY ${fyFilter}` : ""}`,
      company: settings.companyName,
      companyAddress: settings.companyAddress,
      columns,
      rows: rows.map((r) => [
        r.employeeCode,
        r.employeeName,
        r.location,
        r.salaryMonth,
        r.financialYear,
        `₹${r.grossSalary.toLocaleString("en-IN")}`,
        `₹${r.deductions.toLocaleString("en-IN")}`,
        `₹${r.netSalary.toLocaleString("en-IN")}`,
        r.paymentStatus,
        r.documentationStatus,
      ]),
    });
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="BSC_Salary_Documentation_Report.pdf"',
        "Cache-Control": "no-store",
      },
    });
  }

  const buffer = await createWorkbook(
    [
      {
        name: "Salary Documentation",
        columns: [
          { header: "Employee Number", key: "employeeCode", width: 18 },
          { header: "Employee Name", key: "employeeName", width: 24 },
          { header: "Location", key: "location", width: 14 },
          { header: "Designation", key: "designation", width: 22 },
          { header: "Month", key: "salaryMonth", width: 12 },
          { header: "Financial Year", key: "financialYear", width: 14 },
          { header: "Gross Salary", key: "grossSalary", width: 16, numFmt: "#,##0.00" },
          { header: "Deductions", key: "deductions", width: 16, numFmt: "#,##0.00" },
          { header: "Net Salary", key: "netSalary", width: 16, numFmt: "#,##0.00" },
          { header: "Payment Status", key: "paymentStatus", width: 15 },
          { header: "Documentation Status", key: "documentationStatus", width: 18 },
          { header: "Last Updated", key: "updatedAt", width: 14 },
        ],
        rows,
        freezeCols: 2,
      },
    ],
    { title: "Salary Documentation Report", company: settings.companyName },
  );

  return xlsxResponse(buffer, "BSC_Salary_Documentation_Report.xlsx");
}

export const GET = handler(
  trackDownload(salaryExportImpl, (req) => {
    const p = req.nextUrl.searchParams;
    return {
      kind: "EXPORT",
      reportName: `salary-docs:${p.get("type") ?? p.get("report") ?? "export"}`,
      format: p.get("format") ?? "xlsx",
      filters: filtersFromQuery(req, ["format"]),
      permission: "salary_docs.export",
    };
  }),
);
