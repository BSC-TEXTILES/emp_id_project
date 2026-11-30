import { exportPhoto } from "./photo";
import ExcelJS from "exceljs";
import { tryReadLocal } from "../storage";

export type SheetSpec = {
  name: string;
  columns: { header: string; key: string; width?: number }[];
  rows: Record<string, string | number | null | undefined>[];
  photoColumnKey?: string;
  photoData?: Map<number, Uint8Array>;
};

export async function createWorkbook(
  sheets: SheetSpec[],
  meta: { title: string; company: string },
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = meta.company;
  workbook.created = new Date();

  for (const sheetSpec of sheets) {
    const sheet = workbook.addWorksheet(sheetSpec.name.slice(0, 31), {
      views: [{ state: "frozen", ySplit: 3 }],
      pageSetup: { orientation: "landscape", fitToPage: true },
    });

    const photoColumnIdx = sheetSpec.photoColumnKey
      ? sheetSpec.columns.findIndex((c) => c.key === sheetSpec.photoColumnKey)
      : -1;

    sheet.columns = sheetSpec.columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 22 }));

    sheet.mergeCells(1, 1, 1, Math.max(1, sheetSpec.columns.length));
    const title = sheet.getCell(1, 1);
    title.value = `${meta.company} — ${meta.title}`;
    title.font = { bold: true, size: 14, color: { argb: "FF1E438A" } };
    title.alignment = { vertical: "middle" };

    sheet.mergeCells(2, 1, 2, Math.max(1, sheetSpec.columns.length));
    const subtitle = sheet.getCell(2, 1);
    subtitle.value = `Generated ${new Date().toLocaleString("en-IN")}`;
    subtitle.font = { size: 9, color: { argb: "FF64748B" } };

    const headerRow = sheet.getRow(3);
    headerRow.values = sheetSpec.columns.map((c) => c.header);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    headerRow.alignment = { vertical: "middle" };
    headerRow.height = 22;
    headerRow.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E438A" } };
      cell.border = { bottom: { style: "thin", color: { argb: "FFCBD5E1" } } };
    });

    let rowIndex = 0;
    for (const row of sheetSpec.rows) {
      rowIndex++;
      const addedRow = sheet.addRow(row);

      if (photoColumnIdx >= 0 && sheetSpec.photoData) {
        const photoBuffer = sheetSpec.photoData.get(rowIndex);
        if (photoBuffer) {
          try {
            const imageId = workbook.addImage({
              buffer: await exportPhoto(photoBuffer) as any,
              extension: photoBuffer[0] === 0xff ? "jpeg" : "png",
            });
            const colLetter = String.fromCharCode(65 + photoColumnIdx);
            sheet.addImage(imageId, {
              tl: { col: photoColumnIdx, row: rowIndex + 2 },
              ext: { width: 60, height: 80 },
            });
            // Set row height for photo
            const targetRow = sheet.getRow(rowIndex + 3);
            targetRow.height = 60;
          } catch {
            // Skip if image cannot be embedded
          }
        }
      }

      addedRow.eachCell((cell) => {
        cell.font = { size: 10 };
        cell.alignment = { vertical: "middle", wrapText: false };
        cell.border = { bottom: { style: "hair", color: { argb: "FFE2E8F0" } } };
      });
    }

    sheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: sheetSpec.columns.length } };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function loadEmployeePhotos(employeeIds: number[]): Promise<Map<number, Uint8Array>> {
  const photoMap = new Map<number, Uint8Array>();
  for (const id of employeeIds) {
    try {
      const { prisma } = await import("../db");
      const employee = await prisma.employee.findUnique({
        where: { id },
        select: { photoPath: true },
      });
      if (employee?.photoPath) {
        const photo = await tryReadLocal(employee.photoPath);
        if (photo) {
          photoMap.set(id, new Uint8Array(photo));
        }
      }
    } catch {
      // Skip if photo cannot be loaded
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