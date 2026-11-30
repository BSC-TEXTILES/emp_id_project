import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, HttpError } from "../../lib/http";
import { employeeWhereFor } from "../../lib/scope";
import { createCsv } from "../../lib/exports/csv";
import { loadFullEmployees } from "../exports";
import { tryReadLocal } from "../../lib/storage";
import { formatDate } from "../../lib/format";
import { composeAddress, readAddress } from "../../lib/address";
import { PassThrough } from "stream";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("exports.view");
  const p = req.nextUrl.searchParams;
  const q = p.get("q")?.trim();
  const departmentId = p.get("departmentId");
  const sectionId = p.get("sectionId");
  const designationId = p.get("designationId");
  const locationId = p.get("locationId");
  const statusCode = p.get("statusCode");
  const from = p.get("from");
  const to = p.get("to");
  const includePhotos = p.get("photos") === "true";

  const where: Record<string, unknown> = { ...employeeWhereFor(user) };
  if (departmentId) where.departmentId = Number(departmentId);
  if (sectionId) where.sectionId = Number(sectionId);
  if (designationId) where.designationId = Number(designationId);
  if (locationId) where.locationId = Number(locationId);
  if (statusCode) where.statusCode = statusCode;
  if (from || to) {
    where.joiningDate = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
    };
  }
  if (q) {
    where.OR = [
      { employeeCode: { contains: q } },
      { fullName: { contains: q } },
      { fatherName: { contains: q } },
      { mobile: { contains: q } },
    ];
  }

  const rows = await loadFullEmployees(user, p);

  if (rows.length === 0) {
    throw new HttpError(404, "No employees found matching the criteria");
  }

  const columns = [
    "Employee ID", "Full Name", "Father's Name", "Mother's Name",
    "Date of Birth", "Gender", "Blood Group", "Marital Status",
    "Photo Filename", "Mobile Number", "Alternate Mobile", "Email Address",
    "Permanent Address", "Permanent District", "Permanent State", "Permanent PIN",
    "Present Address", "Store Location", "Store Code", "Floor",
    "Department", "Section", "Subsection", "Designation", "Employment Type",
    "Joining Date", "Status", "Reporting Manager",
    "Highest Qualification", "Total Experience", "Previous Company",
    "Emergency Contact", "Emergency Mobile",
    "PF UAN", "PF Member ID", "PF Status",
    "ESIC Number", "ESI Eligible", "ESI Status",
    "Bank Name", "Account Holder", "Account Number (Masked)", "IFSC Code", "Branch",
    "Bank Verification", "Active QR Code", "Documents Count", "Created Date",
  ];

  const csvData = rows.map((r) => [
    r.employeeCode,
    r.fullName,
    r.fatherName,
    r.motherName ?? "",
    formatDate(r.dateOfBirth),
    r.gender ?? "",
    r.bloodGroup ?? "",
    r.maritalStatus ?? "",
    r.photoPath ? r.photoPath.split("/").pop() ?? "" : "",
    r.mobile,
    r.altMobile ?? "",
    r.email ?? "",
    composeAddress(readAddress(r as unknown as Record<string, unknown>, "permanent")) || r.permanentAddress || "",
    r.district ?? "",
    r.state ?? "",
    r.pincode ?? "",
    composeAddress(readAddress(r as unknown as Record<string, unknown>, "present")) || r.currentAddress || "",
    r.location?.name ?? "",
    r.location?.code ?? "",
    r.floor?.name ?? r.assignedFloor ?? "",
    r.department?.name ?? "",
    r.section?.name ?? "",
    r.subsection?.name ?? "",
    r.designation?.name ?? "",
    r.employmentType?.name ?? "",
    formatDate(r.joiningDate),
    r.status.name,
    r.reportingManager?.name ?? "",
    r.highestQualification ?? "",
    r.totalExperience ?? "",
    r.previousCompany ?? "",
    r.emergencyContactName ?? "",
    r.emergencyContactPhone ?? "",
    r.uanNumber || r.pfDetail?.uanNumber || "",
    r.pfMemberId || r.pfDetail?.pfMemberId || "",
    r.pfDetail?.verificationStatus ?? (r.uanNumber ? "RECORDED" : "—"),
    r.esicNumber || r.esiDetail?.esicNumber || "",
    r.esiDetail?.isEligible !== false ? "Yes" : "No",
    r.esiDetail?.verificationStatus ?? (r.esicNumber ? "RECORDED" : "—"),
    r.bankName || r.bankDetail?.bankName || "",
    r.accountHolderName || r.bankDetail?.accountHolderName || "",
    r.bankDetail?.accountNumberMasked || "" /* masked in csv */,
    r.ifscCode || r.bankDetail?.ifscCode || "",
    r.branch || r.bankDetail?.branchName || "",
    r.bankDetail?.verificationStatus ?? (r.bankName ? "RECORDED" : "—"),
    r.qrTokens.length ? "Active" : "Not Issued",
    String(r.documents.length),
    formatDate(r.createdAt),
  ]);

  const csv = createCsv(columns, csvData);
  const dateStamp = new Date().toISOString().slice(0, 10);

  const archiverModule = await import("archiver") as unknown as { default: (format: string, options: { zlib: { level: number } }) => any };
  const archive = archiverModule.default("zip", { zlib: { level: 9 } });
  const stream = new PassThrough();

  archive.pipe(stream);
  archive.append(csv, { name: `BSC_Employee_Master_Report_${dateStamp}.csv` });

  if (includePhotos) {
    for (const r of rows) {
      if (r.photoPath) {
        try {
          const photo = await tryReadLocal(r.photoPath);
          if (photo) {
            const filename = r.photoPath.split("/").pop() ?? `photo_${r.employeeCode}.jpg`;
            const safeFilename = `${r.employeeCode}_${filename}`;
            archive.append(photo, { name: `photos/${safeFilename}` });
          }
        } catch {
          // Skip photos that can't be read
        }
      }
    }
  }

  archive.finalize();

  return new Response(stream as unknown as ReadableStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="BSC_Employee_Master_Report_${dateStamp}${includePhotos ? "_with_photos" : ""}.zip"`,
      "Cache-Control": "no-store",
    },
  });
});