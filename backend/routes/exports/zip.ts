import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { requireApiUser, handler, HttpError } from "../../lib/http";
import { employeeWhereFor } from "../../lib/scope";
import { createCsv } from "../../lib/exports/csv";
import { createWorkbook, loadEmployeePhotos } from "../../lib/exports/xlsx";
import { loadFullEmployees } from "../exports";
import { tryReadLocal } from "../../lib/storage";
import { formatDate } from "../../lib/format";
import { composeAddress, readAddress } from "../../lib/address";
import { getSettings } from "../../lib/settings";
import { generateQrPng, qrVerifyUrl, createQrToken } from "../../lib/qr";
import { createEmployeeCardPdf } from "../../lib/exports/pdf";
import { PassThrough } from "stream";
import { filtersFromQuery, trackDownload } from "../../lib/audit-trail/tracker";

async function zipImpl(req: NextRequest): Promise<Response> {
  const user = await requireApiUser("exports.view");
  const p = req.nextUrl.searchParams;
  const settings = await getSettings();

  const rows = await loadFullEmployees(user, p);
  if (rows.length === 0) {
    throw new HttpError(404, "No employees found matching the criteria");
  }

  const columns = [
    "Employee ID",
    "Photograph",
    "Full Name",
    "Father / Husband Relation",
    "Father / Husband Name",
    "Date of Birth",
    "Gender",
    "Blood Group",
    "Marital Status",
    "Mobile Number",
    "Alternate Mobile",
    "Email Address",
    "Permanent Address",
    "Permanent District",
    "Permanent State",
    "Permanent PIN",
    "Present Address",
    "Location (Showroom)",
    "Location Code",
    "Department",
    "Section",
    "Subsection",
    "Designation",
    "Employment Type",
    "Joining Date",
    "Status",
    "Reporting Manager",
    "Highest Qualification",
    "Education Details",
    "Total Experience",
    "Previous Company",
    "Previous Experience",
    "Skills",
    "Certifications",
    "Other Information",
    "Emergency Contact",
    "Emergency Mobile",
    "Emergency Relation",
    "PF UAN",
    "PF Member ID",
    "PF Status",
    "ESIC Number",
    "ESI Eligible",
    "ESI Status",
    "Bank Name",
    "Account Holder",
    "Account Number (Masked)",
    "IFSC Code",
    "Branch",
    "Bank Verification",
    "Active QR Code",
    "Documents Count",
    "Created Date",
    "Updated Date",
  ];

  const csvData = rows.map((r) => {
    const ext = r.photoPath ? r.photoPath.split(".").pop() || "jpg" : "jpg";
    return [
      r.employeeCode,
      r.photoPath ? `photos/${r.employeeCode}.${ext}` : "Not Available",
      r.fullName,
      r.guardianRelation === "HUSBAND" ? "Husband" : "Father",
      r.fatherName,
      formatDate(r.dateOfBirth),
      r.gender ?? "",
      r.bloodGroup ?? "",
      r.maritalStatus ?? "",
      r.mobile,
      r.altMobile ?? "",
      r.email ?? "",
      composeAddress(readAddress(r as unknown as Record<string, unknown>, "permanent")) || r.permanentAddress || "Not Available",
      r.district ?? "",
      r.state ?? "",
      r.pincode ?? "",
      composeAddress(readAddress(r as unknown as Record<string, unknown>, "present")) || r.currentAddress || "Not Available",
      r.location?.name ?? "",
      r.location?.code ?? "",
      r.department?.name ?? "",
      r.section?.name ?? "",
      r.subsection?.name ?? "",
      r.designation?.name ?? "",
      r.employmentType?.name ?? "",
      formatDate(r.joiningDate),
      r.status.name,
      r.reportingManager?.name ?? "",
      r.highestQualification ?? "",
      r.educationDetails ?? "",
      r.totalExperience ?? "",
      r.previousCompany ?? "",
      r.previousExperience ?? "",
      r.skills ?? "",
      r.certifications ?? "",
      r.otherInformation ?? "",
      r.emergencyContactName ?? "",
      r.emergencyContactPhone ?? "",
      r.emergencyContactRelation ?? "",
      r.uanNumber || r.pfDetail?.uanNumber || "",
      r.pfMemberId || r.pfDetail?.pfMemberId || "",
      r.pfDetail?.verificationStatus ?? (r.uanNumber ? "RECORDED" : "—"),
      r.esicNumber || r.esiDetail?.esicNumber || "",
      r.esiDetail?.isEligible !== false ? "Yes" : "No",
      r.esiDetail?.verificationStatus ?? (r.esicNumber ? "RECORDED" : "—"),
      r.bankName || r.bankDetail?.bankName || "",
      r.accountHolderName || r.bankDetail?.accountHolderName || "",
      r.bankDetail?.accountNumberMasked || "",
      r.ifscCode || r.bankDetail?.ifscCode || "",
      r.branch || r.bankDetail?.branchName || "",
      r.bankDetail?.verificationStatus ?? (r.bankName ? "RECORDED" : "—"),
      r.qrTokens.length ? "Active" : "Not Issued",
      String(r.documents.length),
      formatDate(r.createdAt),
      formatDate(r.updatedAt),
    ];
  });

  const csv = createCsv(columns, csvData);
  const dateStamp = new Date().toISOString().slice(0, 10);

  const archiverModule = (await import("archiver")) as unknown as {
    default: (format: string, options: { zlib: { level: number } }) => any;
  };
  const archive = archiverModule.default("zip", { zlib: { level: 9 } });
  const stream = new PassThrough();

  archive.pipe(stream);

  // 1. employees.csv
  archive.append(csv, { name: "employees.csv" });

  // 2. employees.xlsx with embedded photos AND embedded QR codes
  const photosById = await loadEmployeePhotos(rows.map((r) => r.id));
  const photoData = new Map<number, Uint8Array>();
  rows.forEach((r, idx) => {
    const buf = photosById.get(r.id);
    if (buf) photoData.set(idx + 1, buf);
  });

  const qrData = new Map<number, Uint8Array>();
  await Promise.all(
    rows.map(async (r, idx) => {
      let token = r.qrTokens[0];
      if (!token) {
        try {
          token = await createQrToken(r.id, user.id);
        } catch {
          // continue
        }
      }
      if (token) {
        try {
          const qrPng = await generateQrPng(qrVerifyUrl(token.token), 300);
          qrData.set(idx + 1, new Uint8Array(qrPng));
        } catch (err) {
          console.warn(`[export zip] Failed to generate QR for ${r.employeeCode}:`, err);
        }
      }
    })
  );

  const xlsxBuffer = await createWorkbook(
    [
      {
        name: "Employee Master Report",
        columns: columns.map((colName) => ({
          header: colName,
          key: colName.toLowerCase().replace(/[^a-z0-9]/g, "_"),
          width: colName === "Photograph" ? 16 : 22,
        })),
        rows: csvData.map((rowArr) => {
          const rowObj: Record<string, any> = {};
          columns.forEach((colName, cIdx) => {
            rowObj[colName.toLowerCase().replace(/[^a-z0-9]/g, "_")] = rowArr[cIdx];
          });
          return rowObj;
        }),
        photoColumnKey: "photograph",
        photoData,
        rowHeight: 65,
        freezeCols: 3,
      },
    ],
    { title: "Employee Master Report", company: settings.companyName },
  );
  archive.append(xlsxBuffer, { name: "employees.xlsx" });

  // 3. Photos folder with standard naming convention BSC_{code}_{name}_Photo.ext
  for (const r of rows) {
    if (r.photoPath) {
      try {
        const photo = await tryReadLocal(r.photoPath);
        if (photo && photo.length > 0) {
          const ext = r.photoPath.split(".").pop() || "jpg";
          const safeName = r.fullName.replace(/[^a-zA-Z0-9]/g, "_");
          archive.append(photo, { name: `photos/BSC_${r.employeeCode}_${safeName}_Photo.${ext}` });
        }
      } catch {
        // Skip photos that can't be read
      }
    }
  }

  // 4. QR Codes folder with standard naming convention BSC_{code}_{name}_QR.png
  for (const r of rows) {
    let token = r.qrTokens[0];
    if (!token) {
      try {
        token = await createQrToken(r.id, user.id);
      } catch {
        // continue
      }
    }
    if (token) {
      try {
        const qrPng = await generateQrPng(qrVerifyUrl(token.token), 512);
        const safeName = r.fullName.replace(/[^a-zA-Z0-9]/g, "_");
        archive.append(qrPng, { name: `qr-codes/BSC_${r.employeeCode}_${safeName}_QR.png` });
      } catch {
        // continue
      }
    }
  }

  // 5. ID Cards folder with standard naming convention BSC_{code}_{name}_ID_Card.pdf
  for (const r of rows) {
    let token = r.qrTokens[0];
    if (!token) {
      try {
        token = await createQrToken(r.id, user.id);
      } catch {
        // continue
      }
    }
    if (token) {
      try {
        const [qrPng, photo] = await Promise.all([
          generateQrPng(qrVerifyUrl(token.token), 400),
          tryReadLocal(r.photoPath),
        ]);
        const pdf = await createEmployeeCardPdf({
          company: settings.companyName,
          employee: {
            employeeCode: r.employeeCode,
            fullName: r.fullName,
            designation: r.designation?.name ?? null,
            department: r.department?.name ?? null,
            section: r.section?.name ?? null,
            role: r.employmentType?.name ?? null,
            location: r.location?.name ?? null,
            bloodGroup: r.bloodGroup,
            mobile: r.mobile,
          },
          qrPng,
          photo,
        });
        const safeName = r.fullName.replace(/[^a-zA-Z0-9]/g, "_");
        archive.append(Buffer.from(pdf), { name: `id-cards/BSC_${r.employeeCode}_${safeName}_ID_Card.pdf` });
      } catch {
        // continue
      }
    }
  }

  // 6. Documents folder
  for (const r of rows) {
    if (r.documents && r.documents.length > 0) {
      for (const doc of r.documents) {
        if (doc.filePath) {
          try {
            const docBuf = await tryReadLocal(doc.filePath);
            if (docBuf && docBuf.length > 0) {
              const catName = doc.category?.name?.replace(/[^a-zA-Z0-9_-]/g, "_") || "doc";
              const cleanFileName = doc.fileName ? doc.fileName.replace(/[^a-zA-Z0-9._-]/g, "_") : `${doc.id}.pdf`;
              archive.append(docBuf, { name: `documents/${r.employeeCode}/${catName}_${cleanFileName}` });
            }
          } catch {
            // Continue next doc
          }
        }
      }
    }
  }

  // 5. manifest.json
  const manifest = {
    exportTitle: "BSC Textiles Employee Master Package",
    exportedAt: new Date().toISOString(),
    company: settings.companyName,
    totalEmployees: rows.length,
    files: {
      csv: "employees.csv",
      excel: "employees.xlsx",
    },
    employees: rows.map((r) => {
      const ext = r.photoPath ? r.photoPath.split(".").pop() || "jpg" : "jpg";
      return {
        employeeCode: r.employeeCode,
        fullName: r.fullName,
        photo: r.photoPath ? `photos/${r.employeeCode}.${ext}` : null,
        documents: r.documents.map((d: any) => {
          const catName = d.category?.name?.replace(/[^a-zA-Z0-9_-]/g, "_") || "doc";
          const cleanFileName = d.fileName ? d.fileName.replace(/[^a-zA-Z0-9._-]/g, "_") : `${d.id}.pdf`;
          return `documents/${r.employeeCode}/${catName}_${cleanFileName}`;
        }),
      };
    }),
  };
  archive.append(JSON.stringify(manifest, null, 2), { name: "manifest.json" });

  archive.finalize();

  return new Response(stream as unknown as ReadableStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="BSC_Employee_Master_Export_${dateStamp}_Complete.zip"`,
      "Cache-Control": "no-store",
    },
  });
}

export const GET = handler(
  trackDownload(zipImpl, (req) => {
    return {
      kind: "EXPORT",
      reportName: "complete-zip-export",
      format: "zip",
      filters: filtersFromQuery(req),
      permission: "exports.view",
    };
  }),
);