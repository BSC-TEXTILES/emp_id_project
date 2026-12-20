import { exportPhoto, smartCropIdPhoto } from "./photo";
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from "pdf-lib";
import QRCode from "qrcode";

const BRAND = rgb(0.11, 0.27, 0.53);
const BRAND_LIGHT = rgb(0.94, 0.97, 1);
const TEXT = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.39, 0.45, 0.55);
const BORDER = rgb(0.85, 0.89, 0.94);
const ROW_ALT = rgb(0.98, 0.99, 1);

export type PdfColumn = { header: string; width: number };

const WINANSI_EXTRAS = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030,
  0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022,
  0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
]);

/** Sanitizes strings to WinAnsi-safe text so pdf-lib never throws on Unicode characters. */
export function safePdfText(value: unknown): string {
  if (value == null) return "";
  const normalized = String(value)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\u20B9/g, "Rs. ")
    .replace(/\u2192/g, "->")
    .replace(/\u2190/g, "<-")
    .replace(/\u2713|\u2714/g, "Yes")
    .replace(/\u2715|\u2716|\u2717/g, "No")
    .replace(/\s+/g, " ")
    .trim();

  let out = "";
  for (const ch of normalized) {
    const cp = ch.codePointAt(0) ?? 0;
    if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || WINANSI_EXTRAS.has(cp)) {
      out += ch;
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

function truncate(value: unknown, font: PDFFont, size: number, maxWidth: number): string {
  const text = safePdfText(value);
  if (!text) return "";
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && font.widthOfTextAtSize(`${out}…`, size) > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
}

function wrapText(value: unknown, font: PDFFont, size: number, maxWidth: number, maxLines = 4): string[] {
  const text = safePdfText(value);
  if (!text) return ["—"];
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return [text];

  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      if (lines.length >= maxLines) {
        lines[lines.length - 1] = truncate(`${lines[lines.length - 1]} ${word}`, font, size, maxWidth);
        return lines;
      }
      current = "";
    }
    if (font.widthOfTextAtSize(word, size) <= maxWidth) {
      current = word;
    } else {
      let chunk = word;
      while (chunk.length > 0) {
        let end = chunk.length;
        while (end > 1 && font.widthOfTextAtSize(chunk.slice(0, end), size) > maxWidth) end--;
        const part = chunk.slice(0, end);
        chunk = chunk.slice(end);
        if (chunk.length === 0) {
          current = part;
        } else {
          lines.push(part);
          if (lines.length >= maxLines) {
            lines[lines.length - 1] = truncate(lines[lines.length - 1], font, size, maxWidth);
            return lines;
          }
        }
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : ["—"];
}

function stampPageFooters(pages: PDFPage[], font: PDFFont, company: string, margin: number) {
  const total = pages.length;
  pages.forEach((page, idx) => {
    const width = page.getWidth();
    page.drawLine({
      start: { x: margin, y: 26 },
      end: { x: width - margin, y: 26 },
      thickness: 0.5,
      color: BORDER,
    });
    page.drawText(safePdfText(`${company} — Confidential employee record`), {
      x: margin,
      y: 14,
      size: 7,
      font,
      color: MUTED,
    });
    const label = `Page ${idx + 1} of ${total}`;
    page.drawText(label, {
      x: width - margin - font.widthOfTextAtSize(label, 7),
      y: 14,
      size: 7,
      font,
      color: MUTED,
    });
  });
}

async function embedCompactPhoto(doc: PDFDocument, photo: Uint8Array | Buffer, targetW = 180, targetH = 220) {
  const raw = Buffer.from(photo);
  try {
    const { default: sharp } = await import("sharp");
    const jpeg = await sharp(raw, { failOn: "none" })
      .rotate()
      .resize(targetW, targetH, { fit: "cover", position: sharp.strategy.attention })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    return doc.embedJpg(jpeg);
  } catch {
    return embedPhoto(doc, raw);
  }
}

export async function createTablePdf(options: {
  title: string;
  subtitle?: string;
  company: string;
  companyAddress?: string;
  columns: PdfColumn[];
  rows: string[][];
  landscape?: boolean;
  /**
   * Optional photograph per row (same order as rows). When given, the first
   * column is drawn as a photo cell and rows are taller.
   */
  photos?: (Uint8Array | null | undefined)[];
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const landscape = options.landscape ?? true;
  const pageWidth = landscape ? 842 : 595;
  const pageHeight = landscape ? 595 : 842;
  const margin = 32;
  const tableWidth = options.columns.reduce((sum, c) => sum + c.width, 0);
  const scale = Math.min(1, (pageWidth - margin * 2) / tableWidth);
  const widths = options.columns.map((c) => c.width * scale);
  const fontSize = 7.5;
  const withPhotos = Array.isArray(options.photos);
  const rowHeight = withPhotos ? 34 : 18;

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;
  let pageNumber = 1;

  const drawHeader = () => {
    page.drawRectangle({ x: 0, y: pageHeight - 64, width: pageWidth, height: 64, color: BRAND });
    page.drawText(safePdfText(options.company.toUpperCase()), {
      x: margin,
      y: pageHeight - 32,
      size: 14,
      font: bold,
      color: rgb(1, 1, 1),
    });
    page.drawText(safePdfText(options.title), { x: margin, y: pageHeight - 50, size: 9, font, color: rgb(0.82, 0.89, 1) });
    const stamp = safePdfText(`Generated ${new Date().toLocaleString("en-IN")}`);
    page.drawText(stamp, {
      x: pageWidth - margin - font.widthOfTextAtSize(stamp, 7.5),
      y: pageHeight - 32,
      size: 7.5,
      font,
      color: rgb(0.82, 0.89, 1),
    });
    if (options.subtitle) {
      const sub = safePdfText(options.subtitle);
      page.drawText(sub, {
        x: pageWidth - margin - font.widthOfTextAtSize(sub, 7.5),
        y: pageHeight - 50,
        size: 7.5,
        font,
        color: rgb(0.82, 0.89, 1),
      });
    }
    y = pageHeight - 84;
  };

  const drawTableHeader = () => {
    page.drawRectangle({
      x: margin,
      y: y - rowHeight + 4,
      width: pageWidth - margin * 2,
      height: rowHeight,
      color: BRAND_LIGHT,
    });
    let x = margin + 5;
    options.columns.forEach((col, i) => {
      page.drawText(truncate(col.header.toUpperCase(), bold, 7, widths[i] - 6), { x, y: y - 9, size: 7, font: bold, color: BRAND });
      x += widths[i];
    });
    y -= rowHeight;
  };

  const drawFooter = () => {
    page.drawLine({
      start: { x: margin, y: 28 },
      end: { x: pageWidth - margin, y: 28 },
      thickness: 0.5,
      color: BORDER,
    });
    page.drawText(safePdfText(`${options.company} — Confidential employee record`), {
      x: margin,
      y: 16,
      size: 7,
      font,
      color: MUTED,
    });
    const label = `Page ${pageNumber}`;
    page.drawText(label, {
      x: pageWidth - margin - font.widthOfTextAtSize(label, 7),
      y: 16,
      size: 7,
      font,
      color: MUTED,
    });
  };

  drawHeader();
  drawTableHeader();

  let rowIndex = -1;
  for (const row of options.rows) {
    if (y - rowHeight < 50) {
      drawFooter();
      page = doc.addPage([pageWidth, pageHeight]);
      pageNumber += 1;
      drawHeader();
      drawTableHeader();
    }
    page.drawLine({ start: { x: margin, y: y + 2 }, end: { x: pageWidth - margin, y: y + 2 }, thickness: 0.4, color: BORDER });
    let x = margin + 5;
    rowIndex += 1;
    const photo = withPhotos ? options.photos?.[rowIndex] : null;
    if (photo && photo.length) {
      try {
        const image = await embedCompactPhoto(doc, photo, 60, 72);
        const h = rowHeight - 6;
        page.drawImage(image, { x: margin + 4, y: y - h + 1, width: h * (60 / 72), height: h });
      } catch {
        // Unreadable photo: leave the cell empty.
      }
    }
    options.columns.forEach((_, i) => {
      if (withPhotos && i === 0) {
        if (!photo?.length) page.drawText("-", { x, y: y - 8, size: fontSize, font, color: MUTED });
        x += widths[i];
        return;
      }
      const value = row[i] ?? "";
      page.drawText(truncate(value, font, fontSize, widths[i] - 8), {
        x,
        y: y - 8,
        size: fontSize,
        font,
        color: TEXT,
      });
      x += widths[i];
    });
    y -= rowHeight;
  }

  if (!options.rows.length) {
    page.drawText("No records match the selected filters.", { x: margin + 5, y: y - 12, size: 9, font, color: MUTED });
  }
  drawFooter();

  return doc.save();
}

export type EmployeeDossierField = {
  label: string;
  value: string;
  fullWidth?: boolean;
};

export type EmployeeDossierSection = {
  title: string;
  fields: EmployeeDossierField[];
};

export type EmployeeDossierInput = {
  employeeCode: string;
  fullName: string;
  status: string;
  designation?: string | null;
  department?: string | null;
  section?: string | null;
  subsection?: string | null;
  location?: string | null;
  photo?: Uint8Array | Buffer | null;
  qrUrl?: string | null;
  sections: EmployeeDossierSection[];
};

/**
 * Generates a comprehensive, multi-section PDF dossier for one or more employees,
 * embedding each employee's photograph, QR code, and all employee detail sections.
 */
export async function createEmployeeDossiersPdf(options: {
  company: string;
  companyAddress?: string;
  title?: string;
  subtitle?: string;
  employees: EmployeeDossierInput[];
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595;
  const pageHeight = 842;
  const margin = 30;
  const contentWidth = pageWidth - margin * 2;
  const stamp = safePdfText(`Generated ${new Date().toLocaleString("en-IN")}`);
  const pages: PDFPage[] = [];

  if (options.employees.length === 0) {
    const page = doc.addPage([pageWidth, pageHeight]);
    pages.push(page);
    page.drawRectangle({ x: 0, y: pageHeight - 56, width: pageWidth, height: 56, color: BRAND });
    page.drawText(safePdfText(options.company.toUpperCase()), { x: margin, y: pageHeight - 26, size: 13, font: bold, color: rgb(1, 1, 1) });
    page.drawText(safePdfText(options.title ?? "Employee Master Directory"), { x: margin, y: pageHeight - 43, size: 9, font, color: rgb(0.82, 0.89, 1) });
    page.drawText("No employees match the selected filters.", { x: margin, y: pageHeight - 95, size: 10, font, color: MUTED });
    stampPageFooters(pages, font, options.company, margin);
    return doc.save();
  }

  for (let empIdx = 0; empIdx < options.employees.length; empIdx++) {
    const emp = options.employees[empIdx];
    let page = doc.addPage([pageWidth, pageHeight]);
    pages.push(page);

    // Top banner
    page.drawRectangle({ x: 0, y: pageHeight - 52, width: pageWidth, height: 52, color: BRAND });
    page.drawText(safePdfText(options.company.toUpperCase()), {
      x: margin,
      y: pageHeight - 23,
      size: 12.5,
      font: bold,
      color: rgb(1, 1, 1),
    });
    page.drawText(safePdfText(options.title ?? "Employee Master Record — Complete Profile"), {
      x: margin,
      y: pageHeight - 39,
      size: 8.5,
      font,
      color: rgb(0.82, 0.89, 1),
    });

    const empCounter = options.employees.length > 1
      ? `Employee ${empIdx + 1} of ${options.employees.length}  |  ID: ${safePdfText(emp.employeeCode)}`
      : `ID: ${safePdfText(emp.employeeCode)}`;
    page.drawText(empCounter, {
      x: pageWidth - margin - bold.widthOfTextAtSize(empCounter, 8.5),
      y: pageHeight - 23,
      size: 8.5,
      font: bold,
      color: rgb(1, 1, 1),
    });
    page.drawText(stamp, {
      x: pageWidth - margin - font.widthOfTextAtSize(stamp, 7),
      y: pageHeight - 39,
      size: 7,
      font,
      color: rgb(0.82, 0.89, 1),
    });

    // Identity summary box with Photo and QR
    const idBoxTop = pageHeight - 62;
    const idBoxHeight = 84;
    const idBoxBottom = idBoxTop - idBoxHeight;
    page.drawRectangle({
      x: margin,
      y: idBoxBottom,
      width: contentWidth,
      height: idBoxHeight,
      color: BRAND_LIGHT,
      borderColor: BORDER,
      borderWidth: 0.8,
    });

    const hasQr = Boolean(emp.qrUrl);
    const qrSize = 62;
    const qrX = pageWidth - margin - qrSize - 10;
    const qrY = idBoxBottom + 16;

    const photoW = 56;
    const photoH = 70;
    const photoX = hasQr ? qrX - photoW - 10 : pageWidth - margin - photoW - 10;
    const photoY = idBoxBottom + 7;

    let photoDrawn = false;
    if (emp.photo && emp.photo.length > 0) {
      try {
        const img = await embedCompactPhoto(doc, emp.photo, 180, 220);
        page.drawImage(img, { x: photoX, y: photoY, width: photoW, height: photoH });
        photoDrawn = true;
      } catch {
        photoDrawn = false;
      }
    }
    if (!photoDrawn) {
      page.drawRectangle({ x: photoX, y: photoY, width: photoW, height: photoH, color: rgb(0.92, 0.94, 0.97) });
      const noPhoto = "NO PHOTO";
      page.drawText(noPhoto, {
        x: photoX + (photoW - bold.widthOfTextAtSize(noPhoto, 6.5)) / 2,
        y: photoY + photoH / 2 - 2,
        size: 6.5,
        font: bold,
        color: MUTED,
      });
    }
    page.drawRectangle({ x: photoX, y: photoY, width: photoW, height: photoH, borderColor: BORDER, borderWidth: 0.8 });

    if (emp.qrUrl) {
      try {
        const qrBuf = await QRCode.toBuffer(emp.qrUrl, { width: 160, margin: 1 });
        const qrImg = await doc.embedPng(qrBuf);
        page.drawImage(qrImg, { x: qrX, y: qrY, width: qrSize, height: qrSize });
        const qrLabel = "Scan to verify";
        page.drawText(qrLabel, {
          x: qrX + (qrSize - font.widthOfTextAtSize(qrLabel, 6)) / 2,
          y: idBoxBottom + 6,
          size: 6,
          font,
          color: MUTED,
        });
      } catch {
        // Skip QR if generation fails
      }
    }

    const idTextMaxW = photoX - (margin + 14) - 10;
    page.drawText(truncate(emp.fullName.toUpperCase(), bold, 13, idTextMaxW), {
      x: margin + 12,
      y: idBoxTop - 22,
      size: 13,
      font: bold,
      color: TEXT,
    });
    page.drawText(truncate(`Employee ID: ${emp.employeeCode}   |   Status: ${emp.status}`, bold, 8.5, idTextMaxW), {
      x: margin + 12,
      y: idBoxTop - 37,
      size: 8.5,
      font: bold,
      color: BRAND,
    });
    const orgLine = [emp.designation || "—", [emp.department || "—", emp.section, emp.subsection].filter(Boolean).join(" / ")].join("  ·  ");
    page.drawText(truncate(orgLine, font, 8, idTextMaxW), {
      x: margin + 12,
      y: idBoxTop - 52,
      size: 8,
      font,
      color: TEXT,
    });
    page.drawText(truncate(`Location: ${emp.location || "—"}`, font, 7.8, idTextMaxW), {
      x: margin + 12,
      y: idBoxTop - 66,
      size: 7.8,
      font,
      color: MUTED,
    });

    let y = idBoxBottom - 12;

    const addContinuationPage = () => {
      page = doc.addPage([pageWidth, pageHeight]);
      pages.push(page);
      page.drawRectangle({ x: 0, y: pageHeight - 36, width: pageWidth, height: 36, color: BRAND });
      page.drawText(
        truncate(`${options.company.toUpperCase()}  —  ${emp.employeeCode} · ${emp.fullName} (Continued)`, bold, 9.5, contentWidth),
        { x: margin, y: pageHeight - 23, size: 9.5, font: bold, color: rgb(1, 1, 1) },
      );
      y = pageHeight - 50;
    };

    const drawSectionHeader = (title: string) => {
      if (y - 34 < 38) addContinuationPage();
      page.drawRectangle({ x: margin, y: y - 15, width: contentWidth, height: 15, color: BRAND_LIGHT });
      page.drawRectangle({ x: margin, y: y - 15, width: 3, height: 15, color: BRAND });
      page.drawText(truncate(title.toUpperCase(), bold, 7.5, contentWidth - 14), {
        x: margin + 8,
        y: y - 10.5,
        size: 7.5,
        font: bold,
        color: BRAND,
      });
      y -= 24;
    };

    const colGap = 14;
    const halfW = (contentWidth - colGap) / 2;
    const labelW = 92;
    const fullLabelW = 104;

    for (const section of emp.sections) {
      if (!section.fields.length) continue;
      drawSectionHeader(section.title);

      // Group non-fullWidth fields into pairs
      const rows: Array<{ left: EmployeeDossierField; right?: EmployeeDossierField }> = [];
      let pendingLeft: EmployeeDossierField | null = null;
      for (const field of section.fields) {
        if (field.fullWidth) {
          if (pendingLeft) {
            rows.push({ left: pendingLeft });
            pendingLeft = null;
          }
          rows.push({ left: field });
        } else if (!pendingLeft) {
          pendingLeft = field;
        } else {
          rows.push({ left: pendingLeft, right: field });
          pendingLeft = null;
        }
      }
      if (pendingLeft) rows.push({ left: pendingLeft });

      for (const row of rows) {
        const isFull = Boolean(row.left.fullWidth && !row.right);
        const leftValW = isFull ? contentWidth - fullLabelW - 14 : halfW - labelW - 8;
        const rightValW = halfW - labelW - 8;

        const leftLines = wrapText(row.left.value || "—", bold, 7.5, leftValW, isFull ? 4 : 3);
        const rightLines = row.right ? wrapText(row.right.value || "—", bold, 7.5, rightValW, 3) : [];
        const maxLines = Math.max(leftLines.length, rightLines.length, 1);
        const rowH = maxLines * 9.5 + 4;

        if (y - rowH < 36) {
          addContinuationPage();
          drawSectionHeader(`${section.title} (cont.)`);
        }

        const xLeft = margin + 6;
        page.drawText(truncate(row.left.label, font, 7.3, (isFull ? fullLabelW : labelW) - 4), {
          x: xLeft,
          y,
          size: 7.3,
          font,
          color: MUTED,
        });
        leftLines.forEach((line, idx) => {
          page.drawText(line, {
            x: xLeft + (isFull ? fullLabelW : labelW),
            y: y - idx * 9.5,
            size: 7.5,
            font: bold,
            color: TEXT,
          });
        });

        if (row.right) {
          const xRight = margin + halfW + colGap;
          page.drawText(truncate(row.right.label, font, 7.3, labelW - 4), {
            x: xRight,
            y,
            size: 7.3,
            font,
            color: MUTED,
          });
          rightLines.forEach((line, idx) => {
            page.drawText(line, {
              x: xRight + labelW,
              y: y - idx * 9.5,
              size: 7.5,
              font: bold,
              color: TEXT,
            });
          });
        }

        page.drawLine({
          start: { x: margin + 4, y: y - (maxLines - 1) * 9.5 - 4 },
          end: { x: pageWidth - margin - 4, y: y - (maxLines - 1) * 9.5 - 4 },
          thickness: 0.3,
          color: BORDER,
        });

        y -= rowH;
      }
      y -= 6;
    }
  }

  stampPageFooters(pages, font, options.company, margin);
  return doc.save();
}

export type IdCardDetailPdfRow = {
  serialNumber: number;
  employeeCode: string;
  fullName: string;
  fatherName: string;
  guardianRelation?: string | null;
  department: string;
  section: string;
  designation: string;
  location: string;
  joiningDate: string;
  mobile: string;
  bloodGroup: string;
  status: string;
  qrStatus: string;
  qrToken: string;
  qrUrl: string | null;
  photo?: Uint8Array | Buffer | null;
};

/**
 * Generates an Employee ID Card Details PDF with embedded employee photographs,
 * QR codes, and ID card fields sorted in ascending order.
 */
export async function createIdCardDetailsPdf(options: {
  company: string;
  title?: string;
  subtitle?: string;
  rows: IdCardDetailPdfRow[];
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595;
  const pageHeight = 842;
  const margin = 28;
  const contentWidth = pageWidth - margin * 2;
  const cardHeight = 148;
  const cardGap = 10;
  const pages: PDFPage[] = [];
  const stamp = safePdfText(`Generated ${new Date().toLocaleString("en-IN")}`);

  const newPage = (): { page: PDFPage; startY: number } => {
    const page = doc.addPage([pageWidth, pageHeight]);
    pages.push(page);
    page.drawRectangle({ x: 0, y: pageHeight - 54, width: pageWidth, height: 54, color: BRAND });
    page.drawText(safePdfText(options.company.toUpperCase()), { x: margin, y: pageHeight - 24, size: 12.5, font: bold, color: rgb(1, 1, 1) });
    page.drawText(safePdfText(options.title ?? "Employee ID Card Details Report"), { x: margin, y: pageHeight - 40, size: 8.5, font, color: rgb(0.82, 0.89, 1) });
    const rightTop = safePdfText(options.subtitle ?? `${options.rows.length} employee(s)`);
    page.drawText(rightTop, { x: pageWidth - margin - bold.widthOfTextAtSize(rightTop, 8), y: pageHeight - 24, size: 8, font: bold, color: rgb(1, 1, 1) });
    page.drawText(stamp, { x: pageWidth - margin - font.widthOfTextAtSize(stamp, 7), y: pageHeight - 40, size: 7, font, color: rgb(0.82, 0.89, 1) });
    return { page, startY: pageHeight - 66 };
  };

  let { page, startY: y } = newPage();
  if (options.rows.length === 0) {
    page.drawText("No employees match the selected filters.", { x: margin, y: y - 16, size: 9.5, font, color: MUTED });
    stampPageFooters(pages, font, options.company, margin);
    return doc.save();
  }

  for (const row of options.rows) {
    if (y - cardHeight < 36) {
      ({ page, startY: y } = newPage());
    }

    const cardBottom = y - cardHeight;
    page.drawRectangle({
      x: margin,
      y: cardBottom,
      width: contentWidth,
      height: cardHeight,
      color: rgb(1, 1, 1),
      borderColor: BORDER,
      borderWidth: 0.8,
    });
    page.drawRectangle({
      x: margin,
      y: y - 20,
      width: contentWidth,
      height: 20,
      color: BRAND_LIGHT,
    });
    page.drawText(truncate(`#${row.serialNumber}  |  ID: ${row.employeeCode}  |  ${row.fullName.toUpperCase()}`, bold, 8.5, contentWidth - 130), {
      x: margin + 8,
      y: y - 13,
      size: 8.5,
      font: bold,
      color: BRAND,
    });
    const statusLabel = safePdfText(`Status: ${row.status}  |  QR: ${row.qrStatus}`);
    page.drawText(statusLabel, {
      x: pageWidth - margin - 8 - bold.widthOfTextAtSize(statusLabel, 7.5),
      y: y - 13,
      size: 7.5,
      font: bold,
      color: TEXT,
    });

    // Photo left
    const photoW = 54;
    const photoH = 68;
    const photoX = margin + 8;
    const photoY = cardBottom + 36;
    let photoOk = false;
    if (row.photo && row.photo.length > 0) {
      try {
        const img = await embedCompactPhoto(doc, row.photo, 160, 200);
        page.drawImage(img, { x: photoX, y: photoY, width: photoW, height: photoH });
        photoOk = true;
      } catch {
        photoOk = false;
      }
    }
    if (!photoOk) {
      page.drawRectangle({ x: photoX, y: photoY, width: photoW, height: photoH, color: rgb(0.93, 0.95, 0.98) });
      page.drawText("NO PHOTO", { x: photoX + 8, y: photoY + 32, size: 6.5, font: bold, color: MUTED });
    }
    page.drawRectangle({ x: photoX, y: photoY, width: photoW, height: photoH, borderColor: BORDER, borderWidth: 0.7 });

    // QR right
    const qrSize = 62;
    const qrX = pageWidth - margin - qrSize - 8;
    const qrY = cardBottom + 40;
    if (row.qrUrl) {
      try {
        const qrBuf = await QRCode.toBuffer(row.qrUrl, { width: 150, margin: 1 });
        const qrImg = await doc.embedPng(qrBuf);
        page.drawImage(qrImg, { x: qrX, y: qrY, width: qrSize, height: qrSize });
        page.drawText("Scan QR", { x: qrX + 16, y: cardBottom + 30, size: 6, font, color: MUTED });
      } catch {
        page.drawText("QR Error", { x: qrX + 14, y: qrY + 28, size: 6.5, font, color: MUTED });
      }
    } else {
      page.drawRectangle({ x: qrX, y: qrY, width: qrSize, height: qrSize, borderColor: BORDER, borderWidth: 0.6 });
      page.drawText("NO QR", { x: qrX + 18, y: qrY + 28, size: 6.5, font: bold, color: MUTED });
    }

    // Middle fields
    const midX1 = photoX + photoW + 10;
    const midW = (qrX - midX1 - 12) / 2;
    const midX2 = midX1 + midW + 6;
    const guardianLabel = row.guardianRelation === "HUSBAND" ? "Husband" : "Father";
    const pairs: Array<[string, string, string, string]> = [
      [guardianLabel, row.fatherName || "—", "Department", row.department || "—"],
      ["Mobile", row.mobile || "—", "Section", row.section || "—"],
      ["Blood Group", row.bloodGroup || "—", "Designation", row.designation || "—"],
      ["Joining Date", row.joiningDate || "—", "Location", row.location || "—"],
    ];

    let fy = y - 34;
    for (const [l1, v1, l2, v2] of pairs) {
      page.drawText(truncate(l1, font, 7, 52), { x: midX1, y: fy, size: 7, font, color: MUTED });
      page.drawText(truncate(v1, bold, 7.3, midW - 54), { x: midX1 + 52, y: fy, size: 7.3, font: bold, color: TEXT });
      page.drawText(truncate(l2, font, 7, 54), { x: midX2, y: fy, size: 7, font, color: MUTED });
      page.drawText(truncate(v2, bold, 7.3, midW - 56), { x: midX2 + 54, y: fy, size: 7.3, font: bold, color: TEXT });
      fy -= 16;
    }

    // Bottom QR details line inside card
    page.drawLine({ start: { x: margin + 6, y: cardBottom + 23 }, end: { x: pageWidth - margin - 6, y: cardBottom + 23 }, thickness: 0.4, color: BORDER });
    page.drawText(truncate(`QR Token: ${row.qrToken}   |   Verify URL: ${row.qrUrl ?? "Not Issued"}`, font, 6.8, contentWidth - 16), {
      x: margin + 8,
      y: cardBottom + 10,
      size: 6.8,
      font,
      color: MUTED,
    });

    y = cardBottom - cardGap;
  }

  stampPageFooters(pages, font, options.company, margin);
  return doc.save();
}

export type SectionEmployeePdfRow = {
  employeeCode: string;
  fullName: string;
  designation: string;
  location: string;
  mobile: string;
  joiningDate: string;
  status: string;
  photo?: Uint8Array | Buffer | null;
};

export type SectionGroupPdf = {
  department: string;
  section: string;
  totalHeadcount: number;
  activeStaff: number;
  employees: SectionEmployeePdfRow[];
};

/**
 * Generates a Section-Wise PDF in ascending order (Department -> Section -> Employee ID),
 * containing both the section headcount summary and each section's employees with photos.
 */
export async function createSectionsReportPdf(options: {
  company: string;
  title?: string;
  subtitle?: string;
  groups: SectionGroupPdf[];
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595;
  const pageHeight = 842;
  const margin = 28;
  const contentWidth = pageWidth - margin * 2;
  const pages: PDFPage[] = [];
  const stamp = safePdfText(`Generated ${new Date().toLocaleString("en-IN")}`);

  const newPage = (subLabel?: string): { page: PDFPage; y: number } => {
    const page = doc.addPage([pageWidth, pageHeight]);
    pages.push(page);
    page.drawRectangle({ x: 0, y: pageHeight - 54, width: pageWidth, height: 54, color: BRAND });
    page.drawText(safePdfText(options.company.toUpperCase()), { x: margin, y: pageHeight - 24, size: 12.5, font: bold, color: rgb(1, 1, 1) });
    page.drawText(safePdfText(options.title ?? "Section-Wise Employee Report"), { x: margin, y: pageHeight - 40, size: 8.5, font, color: rgb(0.82, 0.89, 1) });
    const rightText = safePdfText(subLabel ?? options.subtitle ?? `${options.groups.length} section(s)`);
    page.drawText(rightText, { x: pageWidth - margin - bold.widthOfTextAtSize(rightText, 8), y: pageHeight - 24, size: 8, font: bold, color: rgb(1, 1, 1) });
    page.drawText(stamp, { x: pageWidth - margin - font.widthOfTextAtSize(stamp, 7), y: pageHeight - 40, size: 7, font, color: rgb(0.82, 0.89, 1) });
    return { page, y: pageHeight - 68 };
  };

  let { page, y } = newPage();

  // Summary block
  page.drawRectangle({ x: margin, y: y - 16, width: contentWidth, height: 16, color: BRAND_LIGHT });
  page.drawText("SECTION-WISE HEADCOUNT SUMMARY (ASCENDING ORDER)", { x: margin + 8, y: y - 11, size: 7.5, font: bold, color: BRAND });
  y -= 20;

  const drawSummaryHeader = () => {
    page.drawRectangle({ x: margin, y: y - 16, width: contentWidth, height: 16, color: rgb(0.95, 0.96, 0.98) });
    page.drawText("DEPARTMENT", { x: margin + 6, y: y - 11, size: 7, font: bold, color: TEXT });
    page.drawText("SECTION", { x: margin + 190, y: y - 11, size: 7, font: bold, color: TEXT });
    page.drawText("TOTAL", { x: margin + 390, y: y - 11, size: 7, font: bold, color: TEXT });
    page.drawText("ACTIVE", { x: margin + 465, y: y - 11, size: 7, font: bold, color: TEXT });
    y -= 18;
  };
  drawSummaryHeader();

  for (let i = 0; i < options.groups.length; i++) {
    const g = options.groups[i];
    if (y - 16 < 44) {
      ({ page, y } = newPage("Summary (cont.)"));
      drawSummaryHeader();
    }
    if (i % 2 === 1) page.drawRectangle({ x: margin, y: y - 14, width: contentWidth, height: 14, color: ROW_ALT });
    page.drawText(truncate(g.department, font, 7.5, 176), { x: margin + 6, y: y - 10, size: 7.5, font, color: TEXT });
    page.drawText(truncate(g.section, bold, 7.5, 190), { x: margin + 190, y: y - 10, size: 7.5, font: bold, color: TEXT });
    page.drawText(String(g.totalHeadcount), { x: margin + 390, y: y - 10, size: 7.5, font, color: TEXT });
    page.drawText(String(g.activeStaff), { x: margin + 465, y: y - 10, size: 7.5, font: bold, color: BRAND });
    page.drawLine({ start: { x: margin, y: y - 14 }, end: { x: pageWidth - margin, y: y - 14 }, thickness: 0.3, color: BORDER });
    y -= 15;
  }

  // Detailed employee roster grouped by section
  y -= 12;
  for (const g of options.groups) {
    if (g.employees.length === 0) continue;
    if (y - 70 < 40) {
      ({ page, y } = newPage());
    }

    page.drawRectangle({ x: margin, y: y - 18, width: contentWidth, height: 18, color: BRAND_LIGHT });
    page.drawRectangle({ x: margin, y: y - 18, width: 3, height: 18, color: BRAND });
    page.drawText(truncate(`${g.department}  /  ${g.section}  (${g.employees.length} employee(s))`, bold, 8.2, contentWidth - 16), {
      x: margin + 8,
      y: y - 12,
      size: 8.2,
      font: bold,
      color: BRAND,
    });
    y -= 24;

    const rowH = 38;
    for (let idx = 0; idx < g.employees.length; idx++) {
      const emp = g.employees[idx];
      if (y - rowH < 36) {
        ({ page, y } = newPage(`${g.department} / ${g.section}`));
      }
      if (idx % 2 === 1) {
        page.drawRectangle({ x: margin, y: y - rowH + 4, width: contentWidth, height: rowH - 4, color: ROW_ALT });
      }
      const pW = 24;
      const pH = 30;
      const pX = margin + 4;
      const pY = y - pH - 1;
      let photoOk = false;
      if (emp.photo && emp.photo.length > 0) {
        try {
          const img = await embedCompactPhoto(doc, emp.photo, 96, 120);
          page.drawImage(img, { x: pX, y: pY, width: pW, height: pH });
          photoOk = true;
        } catch {
          photoOk = false;
        }
      }
      if (!photoOk) {
        page.drawRectangle({ x: pX, y: pY, width: pW, height: pH, color: rgb(0.92, 0.94, 0.97) });
      }
      page.drawRectangle({ x: pX, y: pY, width: pW, height: pH, borderColor: BORDER, borderWidth: 0.5 });

      page.drawText(truncate(emp.employeeCode, bold, 8, 66), { x: margin + 34, y: y - 13, size: 8, font: bold, color: BRAND });
      page.drawText(truncate(emp.fullName.toUpperCase(), bold, 8, 150), { x: margin + 102, y: y - 13, size: 8, font: bold, color: TEXT });
      page.drawText(truncate(emp.designation || "—", font, 7.3, 150), { x: margin + 102, y: y - 24, size: 7.3, font, color: MUTED });
      page.drawText(truncate(emp.location || "—", font, 7.5, 95), { x: margin + 258, y: y - 13, size: 7.5, font, color: TEXT });
      page.drawText(truncate(emp.mobile || "—", font, 7.3, 95), { x: margin + 258, y: y - 24, size: 7.3, font, color: MUTED });
      page.drawText(truncate(emp.joiningDate || "—", font, 7.3, 85), { x: margin + 360, y: y - 13, size: 7.3, font, color: TEXT });
      page.drawText(truncate(emp.status || "—", bold, 7.3, 82), { x: margin + 452, y: y - 13, size: 7.3, font: bold, color: TEXT });

      page.drawLine({ start: { x: margin, y: y - rowH + 4 }, end: { x: pageWidth - margin, y: y - rowH + 4 }, thickness: 0.3, color: BORDER });
      y -= rowH;
    }
    y -= 8;
  }

  stampPageFooters(pages, font, options.company, margin);
  return doc.save();
}

export async function createProfilePdf(options: {
  company: string;
  companyAddress: string;
  title?: string;
  employee: {
    employeeCode: string;
    fullName: string;
    guardianRelation?: string | null;
    fatherName: string;
    mobile: string;
    email: string | null;
    department: string | null;
    section: string | null;
    designation: string | null;
    location: string | null;
    status: string;
    joiningDate: string | null;
    bloodGroup: string | null;
    gender: string | null;
    dateOfBirth: string | null;
    currentAddress: string;
    highestQualification: string | null;
    totalExperience: string | null;
    emergencyContactName: string | null;
    emergencyContactPhone: string | null;
  };
  photo?: Buffer | null;
  qrUrl?: string | null;
}): Promise<Uint8Array> {
  const emp = options.employee;
  return createEmployeeDossiersPdf({
    company: options.company,
    companyAddress: options.companyAddress,
    title: options.title ?? "Employee Profile Record",
    employees: [
      {
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        status: emp.status,
        designation: emp.designation,
        department: emp.department,
        section: emp.section,
        location: emp.location,
        photo: options.photo,
        qrUrl: options.qrUrl,
        sections: [
          {
            title: "Personal Information",
            fields: [
              { label: "Full Name", value: emp.fullName },
              { label: emp.guardianRelation === "HUSBAND" ? "Husband Name" : "Father Name", value: emp.fatherName },
              { label: "Date of Birth", value: emp.dateOfBirth ?? "—" },
              { label: "Gender", value: emp.gender ?? "—" },
              { label: "Blood Group", value: emp.bloodGroup ?? "—" },
              { label: "Mobile", value: emp.mobile },
              { label: "Email", value: emp.email ?? "—" },
              { label: "Address", value: emp.currentAddress, fullWidth: true },
            ],
          },
          {
            title: "Employment",
            fields: [
              { label: "Employee ID", value: emp.employeeCode },
              { label: "Status", value: emp.status },
              { label: "Designation", value: emp.designation ?? "—" },
              { label: "Department / Section", value: `${emp.department ?? "—"}${emp.section ? ` / ${emp.section}` : ""}` },
              { label: "Location", value: emp.location ?? "—" },
              { label: "Joining Date", value: emp.joiningDate ?? "—" },
            ],
          },
          {
            title: "Education & Emergency Contact",
            fields: [
              { label: "Highest Qualification", value: emp.highestQualification ?? "—" },
              { label: "Total Experience", value: emp.totalExperience ?? "—" },
              { label: "Emergency Contact", value: emp.emergencyContactName ?? "—" },
              { label: "Emergency Phone", value: emp.emergencyContactPhone ?? "—" },
            ],
          },
        ],
      },
    ],
  });
}

export async function createRejectedRecordDossierPdf(options: {
  company: string;
  companyAddress: string;
  registration: {
    referenceNo: string;
    fullName: string;
    guardianRelation?: string | null;
    fatherName: string;
    mobile: string;
    email?: string | null;
    dateOfBirth?: string | null;
    gender?: string | null;
    currentAddress: string;
    permanentAddress?: string | null;
    location?: string | null;
    department?: string | null;
    section?: string | null;
    designation?: string | null;
    createdAt: string;
    reviewedAt?: string | null;
    reviewedByName?: string | null;
    rejectionReason?: string | null;
    documents?: { title: string; fileName: string }[];
  };
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const width = 595;
  const height = 842;
  const margin = 36;
  const page = doc.addPage([width, height]);
  const reg = options.registration;

  const navy = rgb(0.04, 0.14, 0.25);
  const red = rgb(0.82, 0.08, 0.12);
  const lightRed = rgb(0.99, 0.94, 0.94);
  const borderRed = rgb(0.94, 0.76, 0.76);
  const muted = rgb(0.4, 0.46, 0.54);
  const borderLight = rgb(0.88, 0.91, 0.95);

  // Top Navy Header Banner
  page.drawRectangle({ x: 0, y: height - 68, width, height: 68, color: navy });
  page.drawText(safePdfText(options.company.toUpperCase()), {
    x: margin,
    y: height - 30,
    size: 14,
    font: bold,
    color: rgb(1, 1, 1),
  });
  page.drawText("OFFICIAL EMPLOYEE REGISTRATION REJECTION DOSSIER", {
    x: margin,
    y: height - 48,
    size: 9,
    font: bold,
    color: rgb(0.82, 0.89, 1),
  });
  const generatedStamp = safePdfText(`Ref: ${reg.referenceNo}  |  Generated: ${new Date().toLocaleDateString("en-IN")}`);
  page.drawText(generatedStamp, {
    x: width - margin - font.widthOfTextAtSize(generatedStamp, 8),
    y: height - 30,
    size: 8,
    font,
    color: rgb(0.82, 0.89, 1),
  });

  // Rejection Status Alert Box
  let y = height - 90;
  const boxW = width - margin * 2;
  page.drawRectangle({
    x: margin,
    y: y - 56,
    width: boxW,
    height: 56,
    color: lightRed,
    borderColor: borderRed,
    borderWidth: 1,
  });

  page.drawText("CURRENT STATUS: REJECTED", {
    x: margin + 12,
    y: y - 18,
    size: 10,
    font: bold,
    color: red,
  });

  const rejDate = reg.reviewedAt ? new Date(reg.reviewedAt).toLocaleString("en-IN") : "Recorded";
  const rejBy = reg.reviewedByName || "Authorized HR Administrator";
  page.drawText(safePdfText(`Rejection Timestamp: ${rejDate}    |    Reviewed By: ${rejBy}`), {
    x: margin + 12,
    y: y - 32,
    size: 8,
    font,
    color: muted,
  });

  const reasonSnippet = safePdfText(`Reason: ${reg.rejectionReason || "Verification criteria not met"}`);
  page.drawText(reasonSnippet.length > 95 ? `${reasonSnippet.slice(0, 92)}...` : reasonSnippet, {
    x: margin + 12,
    y: y - 46,
    size: 8.5,
    font: bold,
    color: red,
  });

  y -= 74;

  // Candidate Details Section
  const sections: { title: string; rows: [string, string][] }[] = [
    {
      title: "CANDIDATE IDENTIFICATION & CONTACT INFORMATION",
      rows: [
        ["Reference Number", reg.referenceNo],
        ["Full Name", reg.fullName],
        [reg.guardianRelation === "HUSBAND" ? "Husband Name" : "Father Name", reg.fatherName],
        ["Date of Birth", reg.dateOfBirth || "—"],
        ["Gender", reg.gender || "—"],
        ["Mobile Number", reg.mobile],
        ["Email Address", reg.email || "—"],
        ["Present Address", reg.currentAddress || "—"],
        ["Permanent Address", reg.permanentAddress || reg.currentAddress || "—"],
      ],
    },
    {
      title: "APPLICATION & POSITION APPLIED DETAILS",
      rows: [
        ["Showroom Location", reg.location || "—"],
        ["Department", reg.department || "—"],
        ["Section / Subsection", reg.section || "—"],
        ["Designation Applied", reg.designation || "—"],
        ["Initial Submission Date", reg.createdAt ? new Date(reg.createdAt).toLocaleDateString("en-IN") : "—"],
      ],
    },
  ];

  for (const sec of sections) {
    page.drawRectangle({ x: margin, y: y - 16, width: boxW, height: 18, color: rgb(0.94, 0.96, 0.99) });
    page.drawText(safePdfText(sec.title), { x: margin + 8, y: y - 11, size: 8, font: bold, color: navy });
    y -= 26;

    for (const [label, val] of sec.rows) {
      page.drawText(safePdfText(label), { x: margin + 8, y, size: 8, font, color: muted });
      const safeVal = safePdfText(val);
      const clipped = safeVal.length > 75 ? `${safeVal.slice(0, 72)}...` : safeVal;
      page.drawText(clipped, { x: margin + 160, y, size: 8, font: bold, color: navy });
      page.drawLine({ start: { x: margin, y: y - 3 }, end: { x: margin + boxW, y: y - 3 }, thickness: 0.3, color: borderLight });
      y -= 14;
    }
    y -= 8;
  }

  // Attached Documents Summary
  if (reg.documents && reg.documents.length > 0) {
    page.drawRectangle({ x: margin, y: y - 16, width: boxW, height: 18, color: rgb(0.94, 0.96, 0.99) });
    page.drawText("ATTACHED SUPPORTING DOCUMENTS", { x: margin + 8, y: y - 11, size: 8, font: bold, color: navy });
    y -= 26;
    for (const docItem of reg.documents.slice(0, 4)) {
      page.drawText(safePdfText(`- ${docItem.title}: ${docItem.fileName}`), { x: margin + 8, y, size: 7.5, font, color: navy });
      y -= 13;
    }
  }

  // Official Signature Block
  y = 100;
  page.drawLine({ start: { x: margin, y }, end: { x: margin + 180, y }, thickness: 0.8, color: muted });
  page.drawText("HR Reviewer / Authority Signature", { x: margin, y: y - 12, size: 7.5, font: bold, color: navy });
  page.drawText(safePdfText(`Name: ${rejBy}`), { x: margin, y: y - 22, size: 7, font, color: muted });

  page.drawLine({ start: { x: width - margin - 180, y }, end: { x: width - margin, y }, thickness: 0.8, color: muted });
  page.drawText("BSC Textiles Compliance & Audit Seal", { x: width - margin - 180, y: y - 12, size: 7.5, font: bold, color: navy });
  page.drawText("Statutory HR Audit Dossier", { x: width - margin - 180, y: y - 22, size: 7, font, color: muted });

  // Confidential Footer
  page.drawLine({ start: { x: margin, y: 36 }, end: { x: width - margin, y: 36 }, thickness: 0.5, color: borderLight });
  page.drawText(safePdfText(`${options.company} — Official Rejection Audit Dossier (Confidential)`), {
    x: margin,
    y: 22,
    size: 7,
    font,
    color: muted,
  });
  page.drawText("Page 1 of 1", {
    x: width - margin - 45,
    y: 22,
    size: 7,
    font,
    color: muted,
  });

  return doc.save();
}

async function embedPhoto(doc: PDFDocument, photo: Buffer) {
  const { buffer, extension } = await smartCropIdPhoto(photo, 320, 370);
  return extension === "jpeg" ? doc.embedJpg(buffer) : doc.embedPng(buffer);
}
