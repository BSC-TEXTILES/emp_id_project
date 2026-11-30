import ExcelJS from "exceljs";

export type SheetSpec = {
  name: string;
  columns: { header: string; key: string; width?: number }[];
  rows: Record<string, string | number | null | undefined>[];
};

export async function createWorkbook(sheets: SheetSpec[], meta: { title: string; company: string }): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = meta.company;
  workbook.created = new Date();

  for (const sheetSpec of sheets) {
    const sheet = workbook.addWorksheet(sheetSpec.name.slice(0, 31), {
      views: [{ state: "frozen", ySplit: 3 }],
      pageSetup: { orientation: "landscape", fitToPage: true },
    });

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

    for (const row of sheetSpec.rows) sheet.addRow(row);

    sheet.eachRow((row, index) => {
      if (index <= 3) return;
      row.eachCell((cell) => {
        cell.font = { size: 10 };
        cell.alignment = { vertical: "middle", wrapText: false };
        cell.border = { bottom: { style: "hair", color: { argb: "FFE2E8F0" } } };
      });
    });

    sheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: sheetSpec.columns.length } };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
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
