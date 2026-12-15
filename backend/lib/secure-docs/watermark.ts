/**
 * Viewer-specific watermarking and read-only previews.
 *
 * Every copy that leaves the server is stamped with the viewer's name, employee
 * ID and the viewing time, so a screenshot, photo or leaked file can be traced
 * back to the account that opened it. (Browsers cannot prevent screenshots or
 * photographs; the watermark is the deterrent.)
 */

export type WatermarkInfo = { name: string; employeeCode?: string | null; at: Date; reference?: string | null };

/** Standard PDF fonts only cover Latin-1; keep the stamp printable everywhere. */
export function toAscii(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatStamp(at: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  // Server-local wall clock (IST on the production host), seconds included.
  return `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())} ${p(at.getHours())}:${p(at.getMinutes())}:${p(at.getSeconds())}`;
}

export function watermarkText(info: WatermarkInfo): string {
  const name = toAscii(info.name) || "User";
  const parts = [name];
  if (info.employeeCode) parts.push(toAscii(info.employeeCode));
  parts.push(formatStamp(info.at));
  if (info.reference) parts.push(toAscii(info.reference));
  return parts.join(" | ");
}

/** Stamps every page with a diagonal tiled watermark and a footer line. */
export async function watermarkPdf(input: Buffer, info: WatermarkInfo): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const { PDFDocument, StandardFonts, rgb, degrees } = await import("pdf-lib");
  const pdf = await PDFDocument.load(input, { ignoreEncryption: true, updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  const footerFont = await pdf.embedFont(StandardFonts.Helvetica);
  const text = watermarkText(info);
  const footer = `CONFIDENTIAL - viewed by ${text}. Unauthorised sharing is prohibited.`;
  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize();
    const size = Math.max(10, Math.min(16, width / 40));
    const textWidth = font.widthOfTextAtSize(text, size);
    const stepX = textWidth + 60;
    const stepY = size * 9;
    for (let y = -height; y < height * 2; y += stepY) {
      for (let x = -width; x < width * 2; x += stepX) {
        page.drawText(text, { x, y, size, font, color: rgb(0.45, 0.45, 0.5), opacity: 0.14, rotate: degrees(30) });
      }
    }
    const footerSize = 7;
    page.drawRectangle({ x: 0, y: 0, width, height: footerSize + 8, color: rgb(1, 1, 1), opacity: 0.85 });
    page.drawText(footer.slice(0, 180), { x: 8, y: 4, size: footerSize, font: footerFont, color: rgb(0.6, 0.1, 0.1) });
  }
  pdf.setProducer("BSC HRMS secure viewer");
  pdf.setCreator("BSC HRMS secure viewer");
  const bytes = await pdf.save({ useObjectStreams: true });
  return { bytes, pageCount: pdf.getPageCount() };
}

function escapeXml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Burns a tiled watermark into an image (output is always JPEG). */
export async function watermarkImage(input: Buffer, info: WatermarkInfo): Promise<Buffer> {
  const { default: sharp } = await import("sharp");
  const base = sharp(input, { failOn: "none" }).rotate();
  const meta = await base.metadata();
  const width = Math.min(meta.width ?? 1600, 2400);
  const resized = await base.resize({ width, withoutEnlargement: true }).toBuffer({ resolveWithObject: true });
  const w = resized.info.width;
  const h = resized.info.height;
  const text = escapeXml(watermarkText(info));
  const fontSize = Math.max(14, Math.round(w / 45));
  const rows: string[] = [];
  for (let y = 0; y < h + w; y += fontSize * 6) {
    rows.push(`<text x="${-w}" y="${y}" font-size="${fontSize}">${(text + "      ").repeat(8)}</text>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g transform="rotate(-30 ${w / 2} ${h / 2})" fill="#475569" fill-opacity="0.18" font-family="Arial, sans-serif" font-weight="700">${rows.join("")}</g></svg>`;
  return sharp(resized.data).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).jpeg({ quality: 82 }).toBuffer();
}

export type SheetPreview = {
  sheets: { name: string; columns: number; rows: string[][]; truncated: boolean; totalRows: number }[];
};

const MAX_ROWS = 1000;
const MAX_COLS = 60;

function cellText(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const v = value as { text?: unknown; result?: unknown; richText?: { text: string }[]; hyperlink?: string; error?: string };
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join("");
    if (v.result !== undefined) return cellText(v.result);
    if (v.text !== undefined) return cellText(v.text);
    if (v.error) return String(v.error);
    return "";
  }
  return String(value);
}

/** Converts a workbook to plain cell values. Formulas, macros and links never reach the browser. */
export async function sheetPreview(input: Buffer, mimeType: string): Promise<SheetPreview> {
  if (mimeType === "text/csv") {
    const { parseCsv } = await import("../csv-parser");
    const { headers, rows } = parseCsv(input.toString("utf8"));
    const body = rows.slice(0, MAX_ROWS).map((r) => headers.slice(0, MAX_COLS).map((h) => r[h] ?? ""));
    return {
      sheets: [{ name: "Sheet1", columns: Math.min(headers.length, MAX_COLS), rows: [headers.slice(0, MAX_COLS), ...body], truncated: rows.length > MAX_ROWS, totalRows: rows.length + 1 }],
    };
  }
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(input as unknown as ArrayBuffer);
  const sheets: SheetPreview["sheets"] = [];
  workbook.eachSheet((sheet) => {
    if (sheet.state && sheet.state !== "visible") return;
    const columns = Math.min(sheet.columnCount, MAX_COLS);
    const rows: string[][] = [];
    const total = sheet.rowCount;
    for (let r = 1; r <= Math.min(total, MAX_ROWS); r++) {
      const row = sheet.getRow(r);
      const out: string[] = [];
      for (let c = 1; c <= columns; c++) out.push(cellText(row.getCell(c).value));
      rows.push(out);
    }
    sheets.push({ name: sheet.name, columns, rows, truncated: total > MAX_ROWS, totalRows: total });
  });
  return { sheets };
}
