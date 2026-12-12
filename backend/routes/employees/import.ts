import { NextRequest } from "next/server";
import { db, ensureDbSynced } from "../../lib/db";
import { requireApiUser, handler, json, HttpError } from "../../lib/http";
import { employeeWhereFor } from "../../lib/scope";
import { parseCsv } from "../../lib/csv-parser";
import { saveUploadedFile, ALLOWED_IMAGE_TYPES } from "../../lib/storage";
import { writeAudit } from "../../lib/audit";
import { getAuditContext } from "../../lib/audit-trail/context";
import { recordAuditEvent } from "../../lib/audit-trail/ledger";
import JSZip from "jszip";

type ChangeRecord = {
  field: string;
  label: string;
  current: string;
  next: string;
};

type RowPreview = {
  employeeCode: string;
  fullName: string;
  status: "READY" | "UNCHANGED" | "NOT_FOUND" | "INVALID";
  message?: string;
  changes: ChangeRecord[];
  hasPhotoUpdate: boolean;
};

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("employees.edit");
  await ensureDbSynced().catch(() => undefined);

  const action = req.nextUrl.searchParams.get("action") ?? "preview";
  if (!["preview", "commit"].includes(action)) {
    throw new HttpError(400, "Invalid action. Allowed: 'preview' or 'commit'");
  }

  const formData = await req.formData();
  const file = formData.get("file");

  if (!(file instanceof File)) {
    throw new HttpError(400, "Please upload a CSV or ZIP file");
  }

  const fileBuffer = Buffer.from(await file.arrayBuffer());
  const fileName = file.name.toLowerCase();

  let csvContent = "";
  const photoFiles = new Map<string, Buffer>(); // Key: uppercase employeeCode (e.g. BSC0001)

  if (fileName.endsWith(".zip")) {
    const zip = await JSZip.loadAsync(fileBuffer);
    let foundCsv = false;

    // Find the first CSV file
    for (const [relativePath, zipEntry] of Object.entries(zip.files)) {
      if (!zipEntry.dir && relativePath.toLowerCase().endsWith(".csv")) {
        csvContent = await zipEntry.async("string");
        foundCsv = true;
        break;
      }
    }

    if (!foundCsv) {
      throw new HttpError(400, "No CSV file found inside the uploaded ZIP archive.");
    }

    // Collect photos if any
    for (const [relativePath, zipEntry] of Object.entries(zip.files)) {
      if (zipEntry.dir) continue;
      const lower = relativePath.toLowerCase();
      if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png") || lower.endsWith(".webp")) {
        // Extract filename without path and extension to match employeeCode
        const base = relativePath.split("/").pop() ?? "";
        const codeMatch = base.match(/^([A-Za-z0-9_-]+)/);
        if (codeMatch) {
          const code = codeMatch[1].toUpperCase();
          const photoBuf = await zipEntry.async("nodebuffer");
          photoFiles.set(code, photoBuf);
        }
      }
    }
  } else {
    // Direct CSV upload
    csvContent = fileBuffer.toString("utf8");
  }

  const { headers, rows } = parseCsv(csvContent);
  if (rows.length === 0) {
    throw new HttpError(400, "The uploaded CSV file is empty or contains no data rows.");
  }

  // Pre-load lookup master data for matching names to IDs
  const [departments, sections, subsections, designations, locations, statuses, employmentTypes] =
    await Promise.all([
      db.department.findMany({ select: { id: true, name: true } }),
      db.employeeSection.findMany({ select: { id: true, name: true, departmentId: true } }),
      db.subsection.findMany({ select: { id: true, name: true, sectionId: true } }),
      db.designation.findMany({ select: { id: true, name: true } }),
      db.location.findMany({ select: { id: true, name: true, code: true } }),
      db.employeeStatus.findMany({ select: { code: true, name: true } }),
      db.employmentType.findMany({ select: { id: true, name: true } }),
    ]);

  // Helper map finders
  const normalize = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

  const findDept = (val: string) =>
    departments.find((d: { id: number; name: string }) => normalize(d.name) === normalize(val) || String(d.id) === val.trim());
  const findSec = (val: string, deptId?: number) =>
    sections.find(
      (s: { id: number; name: string; departmentId: number | null }) =>
        (normalize(s.name) === normalize(val) || String(s.id) === val.trim()) &&
        (!deptId || !s.departmentId || s.departmentId === deptId),
    );
  const findDesig = (val: string) =>
    designations.find((d: { id: number; name: string }) => normalize(d.name) === normalize(val) || String(d.id) === val.trim());
  const findLoc = (val: string) =>
    locations.find(
      (l: { id: number; name: string; code: string }) =>
        normalize(l.name) === normalize(val) || normalize(l.code) === normalize(val) || String(l.id) === val.trim(),
    );
  const findStatus = (val: string) =>
    statuses.find((s: { code: string; name: string }) => normalize(s.name) === normalize(val) || normalize(s.code) === normalize(val));
  const findEmpType = (val: string) =>
    employmentTypes.find((e: { id: number; name: string }) => normalize(e.name) === normalize(val) || String(e.id) === val.trim());

  // Extract all employeeCodes from CSV
  const codeHeader = headers.find((h) => {
    const norm = normalize(h);
    return norm === "employee id" || norm === "employeecode" || norm === "id" || norm === "employee code";
  });

  if (!codeHeader) {
    throw new HttpError(400, "CSV must contain an 'Employee ID' or 'employeeCode' column to match records.");
  }

  // Pre-load all existing employees from MySQL
  const requestedCodes = rows.map((r) => r[codeHeader]?.trim()).filter(Boolean);
  const existingEmployees = await db.employee.findMany({
    where: { ...employeeWhereFor(user), employeeCode: { in: requestedCodes } },
    include: {
      department: true,
      section: true,
      subsection: true,
      designation: true,
      location: true,
      status: true,
      employmentType: true,
      bankDetail: true,
      pfDetail: true,
      esiDetail: true,
    },
  });

  const empMap = new Map(existingEmployees.map((e) => [e.employeeCode.toUpperCase(), e]));

  // Process rows and build previews/diffs
  const previews: RowPreview[] = [];
  const validUpdates: Array<{
    employeeId: number;
    employeeCode: string;
    data: Record<string, any>;
    photoBuffer?: Buffer;
    changes: ChangeRecord[];
  }> = [];

  for (const row of rows) {
    const rawCode = row[codeHeader]?.trim();
    if (!rawCode) continue;

    const employee = empMap.get(rawCode.toUpperCase());
    if (!employee) {
      previews.push({
        employeeCode: rawCode,
        fullName: row["Full Name"] || row["fullName"] || "—",
        status: "NOT_FOUND",
        message: `Employee ID ${rawCode} not found in database.`,
        changes: [],
        hasPhotoUpdate: false,
      });
      continue;
    }

    const changes: ChangeRecord[] = [];
    const updateData: Record<string, any> = {};

    // Helper to test and queue field update
    const checkField = (
      headerVariants: string[],
      fieldName: string,
      fieldLabel: string,
      currentVal: string | null | undefined,
      transform?: (v: string) => any,
    ) => {
      const hKey = headers.find((h) => headerVariants.some((v) => normalize(h) === normalize(v)));
      if (!hKey || row[hKey] === undefined) return;
      const nextRaw = row[hKey]?.trim() ?? "";
      if (nextRaw === "") return; // Skip empty cells (preserve existing values)

      const curStr = currentVal?.trim() ?? "";
      if (normalize(curStr) !== normalize(nextRaw)) {
        changes.push({
          field: fieldName,
          label: fieldLabel,
          current: curStr || "—",
          next: nextRaw,
        });
        updateData[fieldName] = transform ? transform(nextRaw) : nextRaw;
      }
    };

    // 1. Personal & Contact fields
    checkField(["Full Name", "fullName", "Name", "Employee Name"], "fullName", "Full Name", employee.fullName);
    checkField(["Guardian Relation", "Relation", "guardianRelation"], "guardianRelation", "Father / Husband Relation", employee.guardianRelation, (v) =>
      v.trim().toUpperCase() === "HUSBAND" ? "HUSBAND" : "FATHER",
    );
    checkField(["Father / Husband Name", "Father Name", "Husband Name", "Father's Name", "fatherName"], "fatherName", "Father / Husband Name", employee.fatherName);
    checkField(["Mobile Number", "mobile", "Mobile", "Phone"], "mobile", "Mobile Number", employee.mobile);
    checkField(["Alternate Mobile", "altMobile"], "altMobile", "Alternate Mobile", employee.altMobile);
    checkField(["Email Address", "email", "Email"], "email", "Email Address", employee.email);
    checkField(["Gender", "gender"], "gender", "Gender", employee.gender);
    checkField(["Blood Group", "bloodGroup"], "bloodGroup", "Blood Group", employee.bloodGroup);
    checkField(["Marital Status", "maritalStatus"], "maritalStatus", "Marital Status", employee.maritalStatus);

    // 2. Dates
    checkField(["Date of Birth", "dateOfBirth", "DOB"], "dateOfBirth", "Date of Birth", employee.dateOfBirth?.toISOString().slice(0, 10), (v) => {
      const d = new Date(v);
      return isNaN(d.getTime()) ? undefined : d;
    });

    checkField(["Joining Date", "joiningDate"], "joiningDate", "Joining Date", employee.joiningDate?.toISOString().slice(0, 10), (v) => {
      const d = new Date(v);
      return isNaN(d.getTime()) ? undefined : d;
    });

    // 3. Addresses
    checkField(["Permanent Address", "permanentAddress"], "permanentAddress", "Permanent Address", employee.permanentAddress);
    checkField(["Permanent District", "district"], "district", "District", employee.district);
    checkField(["Permanent State", "state"], "state", "State", employee.state);
    checkField(["Permanent PIN", "pincode"], "pincode", "PIN Code", employee.pincode);
    checkField(["Present Address", "presentAddress", "currentAddress"], "currentAddress", "Present Address", employee.currentAddress);

    // 4. Organizational Structure
    const deptKey = headers.find((h) => ["Department", "department"].some((v) => normalize(h) === normalize(v)));
    if (deptKey && row[deptKey]?.trim()) {
      const dMatch = findDept(row[deptKey]);
      if (dMatch && dMatch.id !== employee.departmentId) {
        changes.push({
          field: "departmentId",
          label: "Department",
          current: employee.department?.name ?? "—",
          next: dMatch.name,
        });
        updateData.departmentId = dMatch.id;
      }
    }

    const secKey = headers.find((h) => ["Section", "section"].some((v) => normalize(h) === normalize(v)));
    if (secKey && row[secKey]?.trim()) {
      const sMatch = findSec(row[secKey], updateData.departmentId ?? employee.departmentId);
      if (sMatch && sMatch.id !== employee.sectionId) {
        changes.push({
          field: "sectionId",
          label: "Section",
          current: employee.section?.name ?? "—",
          next: sMatch.name,
        });
        updateData.sectionId = sMatch.id;
      }
    }

    const desigKey = headers.find((h) => ["Designation", "designation"].some((v) => normalize(h) === normalize(v)));
    if (desigKey && row[desigKey]?.trim()) {
      const dgMatch = findDesig(row[desigKey]);
      if (dgMatch && dgMatch.id !== employee.designationId) {
        changes.push({
          field: "designationId",
          label: "Designation",
          current: employee.designation?.name ?? "—",
          next: dgMatch.name,
        });
        updateData.designationId = dgMatch.id;
      }
    }

    const locKey = headers.find((h) => ["Location", "Location (Showroom)", "Store Location"].some((v) => normalize(h) === normalize(v)));
    if (locKey && row[locKey]?.trim()) {
      const lMatch = findLoc(row[locKey]);
      if (lMatch && lMatch.id !== employee.locationId) {
        if (user.locationScoped && !user.scopeLocationIds.includes(lMatch.id)) {
          throw new HttpError(403, `Forbidden: cannot move employee ${employee.employeeCode} to an out-of-scope location`);
        }
        changes.push({
          field: "locationId",
          label: "Location",
          current: employee.location?.name ?? "—",
          next: lMatch.name,
        });
        updateData.locationId = lMatch.id;
      }
    }

    const statusKey = headers.find((h) => ["Status", "Employment Status"].some((v) => normalize(h) === normalize(v)));
    if (statusKey && row[statusKey]?.trim()) {
      const stMatch = findStatus(row[statusKey]);
      if (stMatch && stMatch.code !== employee.statusCode) {
        changes.push({
          field: "statusCode",
          label: "Employment Status",
          current: employee.status.name,
          next: stMatch.name,
        });
        updateData.statusCode = stMatch.code;
      }
    }

    // 5. Additional Information & Qualifications
    checkField(["Highest Qualification", "qualification"], "highestQualification", "Highest Qualification", employee.highestQualification);
    checkField(["Education Details", "educationDetails"], "educationDetails", "Education Details", employee.educationDetails);
    checkField(["Total Experience", "experience"], "totalExperience", "Total Experience", employee.totalExperience);
    checkField(["Previous Company", "previousCompany"], "previousCompany", "Previous Company", employee.previousCompany);
    checkField(["Previous Experience", "previousExperience"], "previousExperience", "Previous Experience", employee.previousExperience);
    checkField(["Skills", "skills"], "skills", "Skills", employee.skills);
    checkField(["Certifications", "certifications"], "certifications", "Certifications", employee.certifications);
    checkField(["Other Information", "otherInformation"], "otherInformation", "Other Information", employee.otherInformation);

    // 6. Emergency Contacts
    checkField(["Emergency Contact", "emergencyName"], "emergencyContactName", "Emergency Contact Name", employee.emergencyContactName);
    checkField(["Emergency Mobile", "emergencyPhone"], "emergencyContactPhone", "Emergency Mobile", employee.emergencyContactPhone);
    checkField(["Emergency Relation", "emergencyRelation"], "emergencyContactRelation", "Emergency Relation", employee.emergencyContactRelation);

    // 7. Statutory & Bank
    checkField(["PF UAN", "uan"], "uanNumber", "PF UAN", employee.uanNumber);
    checkField(["PF Member ID", "pfMemberId"], "pfMemberId", "PF Member ID", employee.pfMemberId);
    checkField(["ESIC Number", "esic"], "esicNumber", "ESIC Number", employee.esicNumber);
    checkField(["Bank Name", "bankName"], "bankName", "Bank Name", employee.bankName);
    checkField(["Account Holder Name", "accountHolder"], "accountHolderName", "Account Holder", employee.accountHolderName);
    checkField(["IFSC Code", "ifscCode"], "ifscCode", "IFSC Code", employee.ifscCode);
    checkField(["Branch Name", "branch"], "branch", "Branch", employee.branch);

    // Check if new photo was bundled in ZIP
    const photoBuf = photoFiles.get(employee.employeeCode.toUpperCase());
    const hasPhoto = Boolean(photoBuf && photoBuf.length > 0);
    if (hasPhoto) {
      changes.push({
        field: "photo",
        label: "Photograph",
        current: employee.photoPath ? "Existing photo" : "No photo",
        next: "New uploaded image from archive",
      });
    }

    const hasChanges = changes.length > 0;
    previews.push({
      employeeCode: employee.employeeCode,
      fullName: employee.fullName,
      status: hasChanges ? "READY" : "UNCHANGED",
      message: hasChanges ? `${changes.length} change(s) detected` : "Record matches database; no changes needed.",
      changes,
      hasPhotoUpdate: hasPhoto,
    });

    if (hasChanges) {
      validUpdates.push({
        employeeId: employee.id,
        employeeCode: employee.employeeCode,
        data: updateData,
        photoBuffer: photoBuf,
        changes,
      });
    }
  }

  // If action is preview, return the diffs to UI for review
  if (action === "preview") {
    return json({
      totalRows: rows.length,
      readyCount: validUpdates.length,
      unchangedCount: previews.filter((p) => p.status === "UNCHANGED").length,
      notFoundCount: previews.filter((p) => p.status === "NOT_FOUND").length,
      previews,
    });
  }

  // Action is commit: execute updates inside transaction
  const confirmedCodes = new Set(validUpdates.map((u) => u.employeeCode.toUpperCase()));
  let updatedCount = 0;
  const importTx = getAuditContext()?.transactionId ?? `IMP-${Date.now().toString(36)}`;
  const codeCounts = new Map<string, number>();
  for (const pv of previews) codeCounts.set(pv.employeeCode.toUpperCase(), (codeCounts.get(pv.employeeCode.toUpperCase()) ?? 0) + 1);
  const duplicateRows = [...codeCounts.values()].filter((n) => n > 1).reduce((sum, n) => sum + n - 1, 0);
  const unchangedRows = previews.filter((pv) => pv.status === "UNCHANGED").length;
  const notFoundRows = previews.filter((pv) => pv.status === "NOT_FOUND").length;
  const rowErrors: { employeeCode: string; error: string }[] = previews
    .filter((pv) => pv.status === "NOT_FOUND")
    .map((pv) => ({ employeeCode: pv.employeeCode, error: pv.message ?? "Employee not found" }));
  await recordAuditEvent({
    eventType: "IMPORT_STARTED",
    description: `Employee import started: ${file.name} (${rows.length} row(s), ${validUpdates.length} with changes)`,
    permission: "employees.edit",
    entity: "import",
    entityId: "employees",
    import: { importTransactionId: importTx, importType: "EMPLOYEE_CSV_ZIP", fileName: file.name, totalRows: rows.length, status: "STARTED" },
  });

  for (const update of validUpdates) {
    if (!confirmedCodes.has(update.employeeCode.toUpperCase())) continue;
    try {

    // Handle photo save if provided
    let photoRelPath: string | undefined;
    if (update.photoBuffer && update.photoBuffer.length > 0) {
      try {
        const fileObj = new File([new Uint8Array(update.photoBuffer)], `${update.employeeCode}.jpg`, {
          type: "image/jpeg",
        });
        const saved = await saveUploadedFile(fileObj, {
          folder: `photos/employees/${update.employeeId}`,
          allowed: ALLOWED_IMAGE_TYPES,
        });
        photoRelPath = saved.relativePath;
      } catch (err) {
        console.warn(`[import commit] Failed to save photo for ${update.employeeCode}:`, err);
      }
    }

    const finalUpdateData = { ...update.data };
    if (photoRelPath) {
      finalUpdateData.photoPath = photoRelPath;
    }

    if (Object.keys(finalUpdateData).length > 0) {
      await db.$transaction(async (tx) => {
        await tx.employee.update({
          where: { id: update.employeeId },
          data: finalUpdateData,
        });

        if (photoRelPath) {
          await tx.employeePhoto.updateMany({
            where: { employeeId: update.employeeId, isPrimary: true },
            data: { isPrimary: false },
          });
          await tx.employeePhoto.create({
            data: {
              employeeId: update.employeeId,
              filePath: photoRelPath,
              mimeType: "image/jpeg",
              size: update.photoBuffer!.length,
              isPrimary: true,
              uploadedById: user.id,
            },
          });
        }
        await recordAuditEvent(
          {
            eventType: "EMPLOYEE_UPDATED",
            description: `${update.employeeCode} updated by import ${file.name}: ${update.changes.map((c) => c.label).join(", ")}`,
            permission: "employees.edit",
            employeeId: update.employeeId,
            employeeCode: update.employeeCode,
            entity: "employee",
            entityId: update.employeeId,
            previousData: Object.fromEntries(update.changes.map((c) => [c.field, c.current ?? null])),
            updatedData: Object.fromEntries(update.changes.map((c) => [c.field, c.next ?? null])),
            metadata: { importTransactionId: importTx, fileName: file.name },
          },
          { tx },
        );
      });
      updatedCount++;
    }
    } catch (error) {
      rowErrors.push({ employeeCode: update.employeeCode, error: error instanceof Error ? error.message : String(error) });
    }
  }

  const failedCount = rowErrors.length - notFoundRows;
  const status = failedCount > 0 ? (updatedCount > 0 ? "PARTIAL" : "FAILED") : "COMPLETED";
  await recordAuditEvent({
    eventType: status === "FAILED" ? "IMPORT_FAILED" : "IMPORT_COMPLETED",
    result: status === "COMPLETED" ? "SUCCESS" : status === "PARTIAL" ? "PARTIAL" : "FAILED",
    description: `Employee import ${status.toLowerCase()}: ${file.name}: ${updatedCount} updated, ${failedCount} failed, ${unchangedRows} unchanged, ${notFoundRows} not found, ${duplicateRows} duplicate`,
    permission: "employees.edit",
    entity: "import",
    entityId: "employees",
    import: {
      importTransactionId: importTx,
      importType: "EMPLOYEE_CSV_ZIP",
      fileName: file.name,
      totalRows: rows.length,
      successRows: updatedCount,
      failedRows: failedCount,
      duplicateRows,
      updatedRows: updatedCount,
      skippedRows: unchangedRows + notFoundRows,
      errorReport: rowErrors.length ? rowErrors : null,
      status,
    },
  });

  // Write audit log
  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "EMPLOYEES_CSV_IMPORT",
    entity: "EMPLOYEE",
    details: `Updated ${updatedCount} employee records via CSV/ZIP import (${validUpdates.map((u) => u.employeeCode).join(", ")})`,
    skipLedger: true,
  });

  return json({
    success: failedCount === 0,
    message:
      failedCount > 0
        ? `Updated ${updatedCount} employee record(s); ${failedCount} failed.`
        : `Successfully updated ${updatedCount} employee record(s).`,
    updatedCount,
    failedCount,
    errors: rowErrors,
    transactionId: importTx,
  });
});
