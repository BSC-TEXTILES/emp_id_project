import Link from "next/link";
import {
  Download,
  ExternalLink,
  FileCheck,
  FileSpreadsheet,
  FileText,
  IdCard,
  QrCode,
  RefreshCcw,
  ShieldCheck,
  Table2,
  UserCheck,
} from "lucide-react";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { prisma } from "@bsc/backend/lib/db";
import { employeeWhereFor } from "@bsc/backend/lib/scope";
import { ReportFilters } from "@/components/reports/report-filters";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { initials } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("exports.view");
  const params = await searchParams;
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");

  const filters = {
    q: get("q"),
    departmentId: get("departmentId"),
    locationId: get("locationId"),
    statusCode: get("statusCode"),
    from: get("from"),
    to: get("to"),
    employeeId: get("employeeId"),
  };
  const allowed = ["q", "departmentId", "locationId", "statusCode", "from", "to"] as const;
  const base = new URLSearchParams();
  for (const key of allowed) if (filters[key]) base.set(key, filters[key]);

  const [departments, locations, employees, categories] = await Promise.all([
    prisma.department.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.location.findMany({
      where: user.roleCode === "LOCATION_MANAGER" ? { id: user.locationId ?? -1 } : { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.employee.findMany({
      where: employeeWhereFor(user),
      orderBy: { employeeCode: "asc" },
      take: 1000,
      select: { id: true, employeeCode: true, fullName: true },
    }),
    prisma.documentCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
  ]);

  const selectedEmployee = filters.employeeId
    ? await prisma.employee.findUnique({
        where: { id: Number(filters.employeeId) },
        include: {
          department: true,
          section: true,
          designation: true,
          location: true,
          qrTokens: { where: { isActive: true }, take: 1 },
          documents: { where: { isCurrent: true }, include: { category: true } },
        },
      })
    : null;

  const link = (report: string, format: string, extra?: Record<string, string>) => {
    const qs = new URLSearchParams(base);
    qs.set("report", report);
    qs.set("format", format);
    for (const [key, value] of Object.entries(extra ?? {})) qs.set(key, value);
    return `/api/exports?${qs.toString()}`;
  };

  // Exactly 11 Reports with CSV, Excel, and PDF formats
  const reports: {
    id: number;
    title: string;
    description: string;
    report: string;
    formats: string[];
    extra?: Record<string, string>;
  }[] = [
    {
      id: 1,
      title: "1. Employee Master Report",
      description: "Comprehensive master report with all database fields: personal, contact, address, employment, statutory PF/ESI, bank, and documents.",
      report: "master",
      formats: ["csv", "xlsx", "pdf", "zip"],
    },
    {
      id: 2,
      title: "2. Employee Personal Details",
      description: "Biographical details, emergency contacts, permanent and present residential addresses.",
      report: "personal",
      formats: ["csv", "xlsx", "pdf"],
    },
    {
      id: 3,
      title: "3. Employee ID Card Details",
      description: "Strictly ID card-related fields: Photo status, ID, full name, father's name, department, section, designation, location, mobile, blood group, and QR code.",
      report: "idcard",
      formats: ["csv", "xlsx", "pdf", "zip"],
    },
    {
      id: 4,
      title: "4. Department-Wise Report",
      description: "Headcount summary per department: total staff, active employees, on leave, and departures.",
      report: "departments",
      formats: ["csv", "xlsx", "pdf"],
    },
    {
      id: 5,
      title: "5. Section-Wise Report",
      description: "Employee distribution by department section and subsection with active staff counts.",
      report: "sections",
      formats: ["csv", "xlsx", "pdf"],
    },
    {
      id: 6,
      title: "6. Location-Wise Report",
      description: "Headcount and departmental breakdown across showrooms (BEL, DAV, SHI, HQ).",
      report: "locations",
      formats: ["csv", "xlsx", "pdf"],
    },
    {
      id: 7,
      title: "7. Employee Joining Report",
      description: "Employee joining history filterable by date range, showroom, and employment type.",
      report: "joining",
      formats: ["csv", "xlsx", "pdf"],
    },
    {
      id: 8,
      title: "8. Registration Queue Report",
      description: "Submitted employee registration forms with verification status and approval trail.",
      report: "registrations",
      formats: ["csv", "xlsx", "pdf"],
    },
    {
      id: 9,
      title: "9. Employee Document Status Report",
      description: "Document compliance metrics: total uploaded, verified, pending review, rejected, and missing categories.",
      report: "documents",
      formats: ["csv", "xlsx", "pdf"],
    },
    {
      id: 10,
      title: "10. PF & ESI Statutory Status Report",
      description: "Statutory Provident Fund UAN, Member ID, ESIC number, and compliance verification status.",
      report: "pf-esi",
      formats: ["csv", "xlsx", "pdf"],
    },
    {
      id: 11,
      title: "11. Employee Bank Verification Report",
      description: "Bank details, branches, IFSC, masked account numbers, and verification audit trail.",
      report: "bank-verification",
      formats: ["csv", "xlsx", "pdf"],
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Reports & Exports Center</h1>
        <p className="page-subtitle">
          Export comprehensive reports in Excel-ready CSV (UTF-8 with BOM), formatted Excel spreadsheets (.xlsx),
          and official branded PDF reports. Active filters apply automatically to all exports.
        </p>
      </div>

      <ReportFilters
        departments={departments}
        locations={locations}
        employees={employees}
        filters={filters}
      />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* 11 Bulk Reports (Left column) */}
        <div className="lg:col-span-7">
          <Card>
            <CardHeader
              title="Statutory & Operational Reports (11 Sections)"
              description="Click CSV, XLSX, or PDF to download the selected report with current filters."
            />
            <CardBody className="divide-y divide-slate-100 p-0">
              {reports.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-slate-50/70 transition-colors">
                  <div className="min-w-0 flex-1 pr-3">
                    <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500 leading-relaxed">{item.description}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.formats.map((format) => (
                      <a
                        key={format}
                        href={link(item.report, format, item.extra)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-brand-800 shadow-sm transition-all"
                        title={`Download ${item.title} as ${format.toUpperCase()}`}
                      >
                        {format === "csv" ? (
                          <Table2 className="h-3.5 w-3.5 text-emerald-600" />
                        ) : format === "xlsx" ? (
                          <FileSpreadsheet className="h-3.5 w-3.5 text-green-700" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 text-red-600" />
                        )}
                        {format.toUpperCase()}
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </CardBody>
          </Card>
        </div>

        {/* Individual Employee Documents & Preview (Right column) */}
        <div className="space-y-5 lg:col-span-5">
          <Card>
            <CardHeader
              title="Individual Employee Documents"
              description="Select an employee to inspect their documents, ID card, and generate individual PDF records."
            />
            <CardBody className="space-y-4">
              <form action="/dashboard/reports" method="get" className="flex flex-wrap gap-2">
                {allowed.map((key) =>
                  filters[key] ? <input key={key} type="hidden" name={key} value={filters[key]} /> : null
                )}
                <select
                  name="employeeId"
                  defaultValue={filters.employeeId}
                  className="h-10 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-brand-500 focus:outline-none"
                >
                  <option value="">Select Employee to Load</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.employeeCode} — {e.fullName}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 shadow-sm"
                >
                  Load
                </button>
              </form>

              {selectedEmployee ? (
                <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                  {/* Employee Mini Card */}
                  <div className="flex items-center gap-3 bg-white p-3 rounded-lg border border-slate-200 shadow-sm">
                    {selectedEmployee.photoPath ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={`/api/employees/${selectedEmployee.id}/photo?t=${Date.now()}`}
                        alt={selectedEmployee.fullName}
                        className="h-14 w-12 rounded-lg object-cover border border-slate-200"
                      />
                    ) : (
                      <div className="flex h-14 w-12 items-center justify-center rounded-lg bg-brand-50 font-bold text-brand-700 border border-brand-200">
                        {initials(selectedEmployee.fullName)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between">
                        <p className="font-semibold text-slate-900 truncate">{selectedEmployee.fullName}</p>
                        <Link
                          href={`/dashboard/employees/${selectedEmployee.id}`}
                          className="text-xs text-brand-700 hover:underline inline-flex items-center gap-0.5"
                        >
                          Profile <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                      <p className="font-mono text-xs font-semibold text-brand-700">{selectedEmployee.employeeCode}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {selectedEmployee.designation?.name ?? "—"} · {selectedEmployee.department?.name ?? "—"}
                      </p>
                      <p className="text-xs text-slate-500">{selectedEmployee.location?.name ?? "—"}</p>
                    </div>
                  </div>

                  {/* QR Code Status */}
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-3 text-xs">
                    <div className="flex items-center gap-2">
                      <QrCode className="h-4 w-4 text-brand-700" />
                      <span className="font-medium text-slate-700">QR Code Status:</span>
                    </div>
                    {selectedEmployee.qrTokens.length ? (
                      <Badge tone="green">Active & Issued</Badge>
                    ) : (
                      <Badge tone="amber">Not Issued</Badge>
                    )}
                  </div>

                  {/* Document Checklist Summary */}
                  <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                    <p className="font-semibold text-slate-800 mb-2">Document Checklist & Verification</p>
                    <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                      {categories.map((cat) => {
                        const docs = selectedEmployee.documents.filter((d) => d.categoryId === cat.id);
                        const isVerified = docs.some((d) => d.verificationStatus === "VERIFIED");
                        const isPending = docs.some((d) => d.verificationStatus === "PENDING");
                        return (
                          <div key={cat.id} className="flex items-center justify-between border-b border-slate-50 pb-1">
                            <span className="text-slate-600 truncate mr-2">{cat.name}</span>
                            {docs.length === 0 ? (
                              <span className="text-[10px] font-semibold text-slate-400">Missing</span>
                            ) : isVerified ? (
                              <span className="text-[10px] font-semibold text-emerald-700">Verified</span>
                            ) : isPending ? (
                              <span className="text-[10px] font-semibold text-amber-700">Pending</span>
                            ) : (
                              <span className="text-[10px] font-semibold text-red-600">Rejected</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Individual PDF Download Buttons */}
                  <div className="grid gap-2 sm:grid-cols-2">
                    <a
                      href={`/api/exports?report=profile&format=pdf&employeeId=${selectedEmployee.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-sm"
                    >
                      <FileText className="h-3.5 w-3.5 text-brand-700" /> Employee Profile (PDF)
                    </a>
                    <a
                      href={`/api/exports?report=id-card&format=pdf&employeeId=${selectedEmployee.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-brand-300 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-800 hover:bg-brand-100 shadow-sm"
                    >
                      <IdCard className="h-3.5 w-3.5 text-brand-700" /> QR ID Card (PDF)
                    </a>
                    <a
                      href={`/api/exports?report=checklist&format=pdf&employeeId=${selectedEmployee.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-sm"
                    >
                      <FileCheck className="h-3.5 w-3.5 text-emerald-700" /> Document Checklist (PDF)
                    </a>
                    <a
                      href={`/api/exports?report=registration-form&format=pdf&employeeId=${selectedEmployee.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-sm"
                    >
                      <Download className="h-3.5 w-3.5 text-slate-600" /> Registration Form (PDF)
                    </a>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  Select an employee from the list above and click <strong>Load</strong> to view their photo, QR code,
                  document checklist status, and download individual PDF documents.
                </div>
              )}
            </CardBody>
          </Card>

          {/* Bulk Actions */}
          <Card>
            <CardHeader
              title="Bulk Operations"
              description="Generate missing QR codes or download all ID cards for filtered employees."
            />
            <CardBody className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <a
                  href={link("master", "zip")}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 shadow-sm"
                  title="Download CSV + Photos ZIP"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-700" />
                  Master Report + Photos (ZIP)
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    const qs = new URLSearchParams(base);
                    const res = await fetch(`/api/qr/bulk-generate?${qs.toString()}`, {
                      method: "POST",
                      headers: { "x-requested-with": "bsc-hrms" },
                    });
                    const data = await res.json();
                    if (!res.ok) {
                      alert(data?.error ?? "Failed to generate QR codes");
                      return;
                    }
                    alert(`QR Codes: ${data.generated} generated, ${data.existing} already existed, ${data.errors} errors`);
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-brand-300 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-800 hover:bg-brand-100 shadow-sm"
                >
                  <RefreshCcw className="h-3.5 w-3.5 text-brand-700" />
                  Generate Missing QR Codes
                </button>
                <a
                  href={`/api/employees/bulk-id-cards?${base.toString()}`}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-brand-300 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-800 hover:bg-brand-100 shadow-sm"
                  title="Download all ID cards as ZIP"
                >
                  <IdCard className="h-3.5 w-3.5 text-brand-700" />
                  Bulk ID Cards (ZIP)
                </a>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Export Standards & Compliance" />
            <CardBody className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
              <p>
                <strong>Excel Compatibility:</strong> CSV files are encoded with UTF-8 BOM (<code className="font-mono text-brand-700">\uFEFF</code>) to guarantee proper display of regional names and special symbols in Microsoft Excel and Google Sheets without import errors.
              </p>
              <p>
                <strong>Leading Zero Preservation:</strong> Mobile numbers, Employee IDs, and PIN codes are protected from truncation.
              </p>
              <p>
                <strong>Security:</strong> Confidential Aadhaar numbers, PAN cards, and bank account numbers are masked (<code className="font-mono text-brand-700">XXXX-XXXX-1234</code>) in bulk exports to adhere to privacy policies.
              </p>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
