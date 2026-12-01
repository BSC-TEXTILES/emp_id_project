import { exportPhoto } from "./photo";
import ExcelJS from "exceljs";
import { tryReadLocal } from "../storage";

export type SheetColumn = {
  header: string;
  key: string;
  width?: number;
  numFmt?: string;
};

/** Converts common date strings into the ISO YYYY-MM-DD format used across exports. */
function excelDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "—" || trimmed === "Not Available") return null;
  if (/^\d{4}-\d{2}-\d{2}([T ].*)?$/.test(trimmed)) return trimmed.slice(0, 10);
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  // Use the calendar date as written locally so timezone offsets never shift a day.
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${parsed.getFullYear()}-${month}-${day}`;
}

export type SheetSpec = {
  name: string;
  columns: SheetColumn[];
  rows: Record<string, unknown>[];
  photoColumnKey?: string;
  photoData?: Map<number, Uint8Array>;
  qrColumnKey?: string;
  qrData?: Map<number, Uint8Array>;
  rowHeight?: number;
  freezeCols?: number;
};

export async function createWorkbook(
  sheets: SheetSpec[],
  meta: { title: string; company: string; before?: (workbook: ExcelJS.Workbook) => void },
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = meta.company;
  workbook.lastModifiedBy = meta.company;
  workbook.created = new Date();
  workbook.modified = new Date();
  meta.before?.(workbook);

  for (const sheetSpec of sheets) {
    const hasPhotos = Boolean(sheetSpec.photoColumnKey && sheetSpec.photoData && sheetSpec.photoData.size > 0);
    const hasQrs = Boolean(sheetSpec.qrColumnKey && sheetSpec.qrData && sheetSpec.qrData.size > 0);
    const hasImages = hasPhotos || hasQrs;
    const freezeCols = sheetSpec.freezeCols ?? (sheetSpec.columns.length > 5 ? 2 : 0);

    const sheet = workbook.addWorksheet(sheetSpec.name.slice(0, 31), {
      views: [
        {
          state: "frozen",
          xSplit: freezeCols,
          ySplit: 3,
          showGridLines: true,
        },
      ],
      pageSetup: {
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        paperSize: 9, // A4
      },
    });

    const photoColumnIdx = sheetSpec.photoColumnKey
      ? sheetSpec.columns.findIndex((c) => c.key === sheetSpec.photoColumnKey)
      : -1;
    const qrColumnIdx = sheetSpec.qrColumnKey
      ? sheetSpec.columns.findIndex((c) => c.key === sheetSpec.qrColumnKey)
      : -1;

    // Apply column widths with reasonable defaults and room for headers
    sheet.columns = sheetSpec.columns.map((c) => {
      // Calculate width based on header length and explicit width
      const headerLength = c.header.length;
      const isDate = c.key.toLowerCase().includes("date") || c.key.toLowerCase().includes("dob") || c.key.toLowerCase().includes("experience");
      const isImage = c.key === sheetSpec.photoColumnKey || c.key === sheetSpec.qrColumnKey || c.key.toLowerCase().includes("photo") || c.key.toLowerCase().includes("qr");
      const calcWidth = Math.max(c.width ?? 18, Math.ceil(headerLength * 1.25) + 3, isDate ? 24 : isImage ? 16 : 14);
      return {
        header: c.header,
        key: c.key,
        width: calcWidth,
      };
    });

    // Row 1: Title Banner
    sheet.mergeCells(1, 1, 1, Math.max(1, sheetSpec.columns.length));
    const title = sheet.getCell(1, 1);
    title.value = `${meta.company.toUpperCase()} — ${meta.title}`;
    title.font = { bold: true, size: 13, color: { argb: "FF0F2B5C" }, name: "Arial" };
    title.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    title.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF0F4FA" },
    };
    sheet.getRow(1).height = 28;

    // Row 2: Subtitle with timestamp & record count
    sheet.mergeCells(2, 1, 2, Math.max(1, sheetSpec.columns.length));
    const subtitle = sheet.getCell(2, 1);
    subtitle.value = `Official Confidential HR Master Data  |  Generated on ${new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}  |  Total Records: ${sheetSpec.rows.length}`;
    subtitle.font = { italic: true, size: 9, color: { argb: "FF64748B" }, name: "Arial" };
    subtitle.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    subtitle.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF8FAFC" },
    };
    sheet.getRow(2).height = 20;

    // Row 3: Header Row (White text, navy blue background, wrapped, centered)
    const headerRow = sheet.getRow(3);
    headerRow.values = sheetSpec.columns.map((c) => c.header);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 9.5, name: "Arial" };
    headerRow.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    headerRow.height = 36;
    headerRow.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
      cell.border = {
        top: { style: "medium", color: { argb: "FF0F2B5C" } },
        bottom: { style: "medium", color: { argb: "FF0F2B5C" } },
        left: { style: "thin", color: { argb: "FF3B82F6" } },
        right: { style: "thin", color: { argb: "FF3B82F6" } },
      };
    });

    // Populate Data Rows
    const defaultRowHeight = hasImages ? (sheetSpec.rowHeight ?? 65) : 22;
    let rowIndex = 0;

    for (const rawRow of sheetSpec.rows) {
      rowIndex++;
      const rowNum = rowIndex + 3; // 1-indexed Excel row number

      // If this row has an image, ensure cell value doesn't clash with the image
      const rowCopy: Record<string, unknown> = { ...rawRow };
      for (const [k, v] of Object.entries(rowCopy)) {
        if (typeof v === "string" && /^[=+\-@\t\r]/.test(v) && !/^[+\-]?\d+(\.\d+)?$/.test(v)) {
          rowCopy[k] = `'${v}`;
        }
        if (/date|dob/i.test(k) && !/experience/i.test(k)) {
          const iso = excelDate(v);
          if (iso) rowCopy[k] = iso;
        }
      }
      if (photoColumnIdx >= 0 && sheetSpec.photoColumnKey) {
        const hasPhoto = Boolean(sheetSpec.photoData?.get(rowIndex)?.length);
        rowCopy[sheetSpec.photoColumnKey] = hasPhoto ? "" : "Not Available";
      }
      if (qrColumnIdx >= 0 && sheetSpec.qrColumnKey) {
        const hasQr = Boolean(sheetSpec.qrData?.get(rowIndex)?.length);
        rowCopy[sheetSpec.qrColumnKey] = hasQr ? "" : "QR Unavailable";
      }

      const addedRow = sheet.addRow(rowCopy);
      addedRow.height = defaultRowHeight;

      // Embed photo into cell if photo data exists
      if (photoColumnIdx >= 0 && sheetSpec.photoData) {
        const photoBuffer = sheetSpec.photoData.get(rowIndex);
        if (photoBuffer && photoBuffer.length > 0) {
          try {
            const { buffer, extension, width, height } = await exportPhoto(photoBuffer);
            const imageId = workbook.addImage({
              buffer: buffer as any,
              extension,
            });

            // Fit the photo inside a fixed frame while keeping its aspect ratio,
            // then centre it in the Employee Photo column.
            const boxWidth = 54;
            const boxHeight = 58;
            let drawWidth = boxWidth;
            let drawHeight = boxHeight;
            if (width && height) {
              const scale = Math.min(boxWidth / width, boxHeight / height);
              drawWidth = Math.max(1, Math.round(width * scale));
              drawHeight = Math.max(1, Math.round(height * scale));
            }
            const columnWidthPx = Math.max(60, (sheetSpec.columns[photoColumnIdx]?.width ?? 16) * 7);
            const leftInset = Math.max(0, (columnWidthPx - drawWidth) / 2) / columnWidthPx;

            sheet.addImage(imageId, {
              tl: { col: photoColumnIdx + Math.min(0.2, leftInset), row: rowNum - 1 + 0.04 },
              ext: { width: drawWidth, height: drawHeight },
              editAs: "oneCell",
            });
          } catch (err) {
            console.warn(`[createWorkbook] Failed to embed photo for row ${rowIndex}:`, err);
            addedRow.getCell(photoColumnIdx + 1).value = "Not Available";
          }
        }
      }

      // Embed QR code into cell if QR data exists
      if (qrColumnIdx >= 0 && sheetSpec.qrData) {
        const qrBuffer = sheetSpec.qrData.get(rowIndex);
        if (qrBuffer && qrBuffer.length > 0) {
          try {
            const imageId = workbook.addImage({
              buffer: qrBuffer as any,
              extension: "png",
            });

            const qrSize = 56;
            const columnWidthPx = Math.max(60, (sheetSpec.columns[qrColumnIdx]?.width ?? 16) * 7);
            const leftInset = Math.max(0, (columnWidthPx - qrSize) / 2) / columnWidthPx;

            // Position QR code neatly centered inside the cell
            sheet.addImage(imageId, {
              tl: { col: qrColumnIdx + Math.min(0.22, leftInset), row: rowNum - 1 + 0.06 },
              ext: { width: qrSize, height: qrSize },
              editAs: "oneCell",
            });
          } catch (err) {
            console.warn(`[createWorkbook] Failed to embed QR code for row ${rowIndex}:`, err);
            addedRow.getCell(qrColumnIdx + 1).value = "QR Unavailable";
          }
        }
      }

      // Style every data cell
      addedRow.eachCell((cell, colNumber) => {
        const colDef = sheetSpec.columns[colNumber - 1];
        cell.font = { size: 9.5, name: "Arial" };
        cell.border = {
          top: { style: "hair", color: { argb: "FFE2E8F0" } },
          bottom: { style: "hair", color: { argb: "FFE2E8F0" } },
          left: { style: "thin", color: { argb: "FFF1F5F9" } },
          right: { style: "thin", color: { argb: "FFF1F5F9" } },
        };

        // Alignments based on data type / column key
        const key = colDef?.key ?? "";
        if (key === "employeeCode" || key === "serialNumber" || key === "photo" || key === "qr" || key === "qrCode" || key === "photoStatus" || key === "gender" || key === "bloodGroup" || key === "status" || key === "joiningDate" || key === "dateOfBirth" || key === "docCount" || key === "qrStatus") {
          cell.alignment = { vertical: "middle", horizontal: "center", wrapText: false };
        } else {
          cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
        }

        // Zebra striping for readability
        if (rowIndex % 2 === 0) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF9FAFB" },
          };
        }

        // Format dates, IDs, and phone numbers explicitly as string text to prevent ####
        if (colDef?.numFmt) {
          cell.numFmt = colDef.numFmt;
        } else if (typeof cell.value === "string" && (/^\d{10,}$/.test(cell.value) || colDef?.key?.toLowerCase().includes("date") || colDef?.key?.toLowerCase().includes("dob") || colDef?.key?.toLowerCase().includes("experience"))) {
          // Explicit text format for phone numbers, UAN, account numbers, and dates
          cell.numFmt = "@";
        }
      });
    }

    // Enable Excel auto-filter across all columns
    if (sheetSpec.columns.length > 0) {
      sheet.autoFilter = {
        from: { row: 3, column: 1 },
        to: { row: 3, column: sheetSpec.columns.length },
      };
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function loadEmployeePhotos(employeeIds: number[]): Promise<Map<number, Uint8Array>> {
  const photoMap = new Map<number, Uint8Array>();
  const unique = [...new Set(employeeIds)];
  if (unique.length === 0) return photoMap;

  const { db } = await import("../db");
  const chunkSize = 500;
  for (let offset = 0; offset < unique.length; offset += chunkSize) {
    const chunk = unique.slice(offset, offset + chunkSize);
    let employees: { id: number; photoPath: string | null }[] = [];
    try {
      employees = await db.employee.findMany({
        where: { id: { in: chunk } },
        select: { id: true, photoPath: true },
      });
    } catch {
      continue;
    }
    // Read sequentially so a large export never spikes memory with hundreds of images at once.
    for (const employee of employees) {
      if (!employee.photoPath) continue;
      try {
        const photo = await tryReadLocal(employee.photoPath);
        if (photo && photo.length > 0) photoMap.set(employee.id, new Uint8Array(photo));
      } catch {
        // Missing photo: the cell shows "Not Available".
      }
    }
  }
  return photoMap;
}

export function xlsxResponse(buffer: Buffer, filename: string): Response {
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
