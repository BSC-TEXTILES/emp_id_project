import { BRAND as BRAND_ASSETS } from "../brand";
import { loadLogoPng } from "../brand-server";
import { exportPhoto } from "./photo";
import { PDFDocument, PDFFont, rgb, StandardFonts } from "pdf-lib";
import QRCode from "qrcode";

const BRAND = rgb(0.11, 0.27, 0.53);
const BRAND_LIGHT = rgb(0.94, 0.97, 1);
const TEXT = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.39, 0.45, 0.55);
const BORDER = rgb(0.85, 0.89, 0.94);

export type PdfColumn = { header: string; width: number };

function truncate(text: string, font: PDFFont, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && font.widthOfTextAtSize(`${out}…`, size) > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
}

export async function createTablePdf(options: {
  title: string;
  subtitle?: string;
  company: string;
  companyAddress?: string;
  columns: PdfColumn[];
  rows: string[][];
  landscape?: boolean;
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
  const rowHeight = 18;

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;
  let pageNumber = 1;

  const drawHeader = () => {
    page.drawRectangle({ x: 0, y: pageHeight - 64, width: pageWidth, height: 64, color: BRAND });
    page.drawText(options.company.toUpperCase(), {
      x: margin,
      y: pageHeight - 32,
      size: 14,
      font: bold,
      color: rgb(1, 1, 1),
    });
    page.drawText(options.title, { x: margin, y: pageHeight - 50, size: 9, font, color: rgb(0.82, 0.89, 1) });
    const stamp = `Generated ${new Date().toLocaleString("en-IN")}`;
    page.drawText(stamp, {
      x: pageWidth - margin - font.widthOfTextAtSize(stamp, 7.5),
      y: pageHeight - 32,
      size: 7.5,
      font,
      color: rgb(0.82, 0.89, 1),
    });
    if (options.subtitle) {
      page.drawText(options.subtitle, {
        x: pageWidth - margin - font.widthOfTextAtSize(options.subtitle, 7.5),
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
      page.drawText(col.header.toUpperCase(), { x, y: y - 9, size: 7, font: bold, color: BRAND });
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
    page.drawText(`${options.company} — Confidential employee record`, {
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
    options.columns.forEach((_, i) => {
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

export async function createProfilePdf(options: {
  company: string;
  companyAddress: string;
  title?: string;
  employee: {
    employeeCode: string;
    fullName: string;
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
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const width = 595;
  const margin = 40;
  const emp = options.employee;

  page.drawRectangle({ x: 0, y: 782, width, height: 60, color: BRAND });
  page.drawText(options.company.toUpperCase(), { x: margin, y: 818, size: 16, font: bold, color: rgb(1, 1, 1) });
  page.drawText(options.title ?? "Employee Profile Record", { x: margin, y: 800, size: 10, font, color: rgb(0.82, 0.89, 1) });
  page.drawText(new Date().toLocaleDateString("en-IN"), {
    x: width - margin - 70,
    y: 818,
    size: 9,
    font,
    color: rgb(0.82, 0.89, 1),
  });

  let y = 750;
  if (options.photo) {
    try {
      const img = await embedPhoto(doc, options.photo);
      page.drawImage(img, { x: width - margin - 72, y: 660, width: 72, height: 90 });
      page.drawRectangle({ x: width - margin - 72, y: 660, width: 72, height: 90, borderColor: BORDER, borderWidth: 0.8 });
    } catch {
      /* webp or unsupported image: skip */
    }
  }
  if (options.qrUrl) {
    try {
      const qrBuf = await QRCode.toBuffer(options.qrUrl, { width: 300, margin: 1 });
      const qr = await doc.embedPng(qrBuf);
      page.drawImage(qr, { x: width - margin - 72, y: 560, width: 72, height: 72 });
      page.drawText("Scan to verify", { x: width - margin - 70, y: 548, size: 6.5, font, color: MUTED });
    } catch {
      /* ignore */
    }
  }

  page.drawText(emp.fullName, { x: margin, y, size: 18, font: bold, color: TEXT });
  page.drawText(`${emp.employeeCode} · ${emp.designation ?? "—"}`, { x: margin, y: y - 16, size: 10, font, color: BRAND });
  page.drawText(`${emp.department ?? "—"}${emp.section ? ` / ${emp.section}` : ""} · ${emp.location ?? "—"}`, {
    x: margin,
    y: y - 30,
    size: 8.5,
    font,
    color: MUTED,
  });
  y -= 60;

  const sections: { title: string; rows: [string, string][] }[] = [
    {
      title: "Personal information",
      rows: [
        ["Father's name", emp.fatherName],
        ["Date of birth", emp.dateOfBirth ?? "—"],
        ["Gender", emp.gender ?? "—"],
        ["Blood group", emp.bloodGroup ?? "—"],
        ["Mobile", emp.mobile],
        ["Email", emp.email ?? "—"],
        ["Address", emp.currentAddress],
      ],
    },
    {
      title: "Employment",
      rows: [
        ["Employee ID", emp.employeeCode],
        ["Status", emp.status],
        ["Designation", emp.designation ?? "—"],
        ["Department / Section", `${emp.department ?? "—"}${emp.section ? ` / ${emp.section}` : ""}`],
        ["Location", emp.location ?? "—"],
        ["Joining date", emp.joiningDate ?? "—"],
      ],
    },
    {
      title: "Education & emergency contact",
      rows: [
        ["Highest qualification", emp.highestQualification ?? "—"],
        ["Total experience", emp.totalExperience ?? "—"],
        ["Emergency contact", emp.emergencyContactName ?? "—"],
        ["Emergency phone", emp.emergencyContactPhone ?? "—"],
      ],
    },
  ];

  for (const section of sections) {
    page.drawRectangle({ x: margin, y: y - 16, width: width - margin * 2, height: 20, color: BRAND_LIGHT });
    page.drawText(section.title.toUpperCase(), { x: margin + 8, y: y - 10, size: 8, font: bold, color: BRAND });
    y -= 30;
    for (const [label, value] of section.rows) {
      page.drawText(label, { x: margin + 8, y, size: 8.5, font, color: MUTED });
      const wrapped = value.length > 90 ? `${value.slice(0, 87)}...` : value;
      page.drawText(wrapped, { x: margin + 170, y, size: 8.5, font: bold, color: TEXT });
      y -= 15;
    }
    y -= 10;
  }

  page.drawText("Confidential — generated from the BSC Textiles HRMS. Sensitive identifiers are masked.", {
    x: margin,
    y: 36,
    size: 7,
    font,
    color: MUTED,
  });
  page.drawText(`Page 1 of 1 · ${options.companyAddress}`, { x: margin, y: 24, size: 6.5, font, color: MUTED });
  return doc.save();
}

export async function createEmployeeCardPdf(options: {
  company: string;
  employee: {
    employeeCode: string;
    fullName: string;
    designation: string | null;
    department: string | null;
    section?: string | null;
    role?: string | null;
    location: string | null;
    bloodGroup: string | null;
    mobile: string;
  };
  qrPng: Buffer;
  photo?: Buffer | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const serif = await doc.embedFont(StandardFonts.TimesRomanBoldItalic);
  const w = (54 * 72) / 25.4;
  const h = (85.6 * 72) / 25.4;
  const navy = rgb(0.03, 0.17, 0.29);
  const red = rgb(0.8, 0.04, 0.08);
  const muted = rgb(0.35, 0.4, 0.5);
  const front = doc.addPage([w, h]);
  const back = doc.addPage([w, h]);

  function centered(page: typeof front, value: string, y: number, size: number, face = font, color = navy) {
    const text = value || "-";
    const fitted = Math.min(size, (w - 18) / Math.max(1, face.widthOfTextAtSize(text, 1)));
    page.drawText(text, { x: (w - face.widthOfTextAtSize(text, fitted)) / 2, y, size: fitted, font: face, color });
  }

  // Official logo
  const logoBytes = await loadLogoPng();
  const logo = logoBytes ? await doc.embedPng(logoBytes) : null;
  const logoW = 76;
  const logoH = logoW / BRAND_ASSETS.aspect;

  // Background and corner accents
  for (const page of [front, back]) {
    page.drawRectangle({ x: 0, y: 0, width: w, height: h, color: rgb(1, 1, 1) });
    // Top-left angled geometric accent (Navy & Red)
    page.drawSvgPath("M 0 0 L 46 0 L 0 46 Z", { x: 0, y: h, color: navy });
    page.drawSvgPath("M 0 35 L 35 0 L 41 0 L 0 41 Z", { x: 0, y: h, color: red });

    // Logo header
    if (logo) {
      page.drawImage(logo, { x: (w - logoW) / 2, y: h - 10 - logoH, width: logoW, height: logoH });
    } else {
      centered(page, "BSC", h - 34, 26, serif, red);
      centered(page, "SINCE 1938", h - 44, 4.5);
    }
  }

  // QR Code Image
  const qr = await doc.embedPng(options.qrPng);

  // FRONT PAGE:
  // Bottom-right geometric accent (Navy & Red)
  front.drawSvgPath("M 40 40 L 0 40 L 40 0 Z", { x: w - 40, y: 0, color: navy });
  front.drawSvgPath("M 40 10 L 10 40 L 4 40 L 40 4 Z", { x: w - 40, y: 0, color: red });

  // Department banner under logo
  const deptHeader = (options.employee.department || "TECH TEAM").toUpperCase();
  centered(front, deptHeader, h - 46, 5.5, bold, navy);
  front.drawLine({ start: { x: 38, y: h - 50 }, end: { x: w - 38, y: h - 50 }, thickness: 0.75, color: red });

  // Photo frame
  const photoW = 66, photoH = 78;
  const photoX = (w - photoW) / 2;
  const photoY = h - 56 - photoH;
  // Border card around photo
  front.drawRectangle({
    x: photoX - 1.5,
    y: photoY - 1.5,
    width: photoW + 3,
    height: photoH + 3,
    borderColor: rgb(0.85, 0.88, 0.92),
    borderWidth: 1,
    color: rgb(0.96, 0.97, 0.99),
  });

  if (options.photo) {
    try {
      const photo = await embedPhoto(doc, options.photo);
      front.drawImage(photo, { x: photoX, y: photoY, width: photoW, height: photoH });
    } catch {
      // Photo rendering fallback
    }
  }

  // Name & Designation below photo
  const nameY = photoY - 12;
  centered(front, options.employee.fullName, nameY, 9.5, bold, navy);
  centered(front, options.employee.designation ?? "Staff", nameY - 9, 6.5, font, muted);

  // Department pill badge
  const deptTag = `BSC ${(options.employee.department ?? "STAFF").toUpperCase()}`;
  const pillW = Math.min(w - 28, Math.max(76, bold.widthOfTextAtSize(deptTag, 6) + 16));
  const pillY = nameY - 23;
  front.drawRectangle({ x: (w - pillW) / 2, y: pillY, width: pillW, height: 11, color: navy });
  centered(front, deptTag, pillY + 3, 5.8, bold, rgb(1, 1, 1));

  // Red divider line
  front.drawLine({ start: { x: 32, y: pillY - 5 }, end: { x: w - 32, y: pillY - 5 }, thickness: 0.75, color: red });

  // Left Details (Employee Information)
  const metaY = pillY - 14;
  const labelX = 14, valX = 48;
  
  // Prominent Employee ID
  front.drawText("ID", { x: labelX, y: metaY, size: 6.5, font: bold, color: navy });
  front.drawText(": " + options.employee.employeeCode, { x: valX, y: metaY, size: 6.5, font: bold, color: navy });

  const roleText = options.employee.role || options.employee.designation || "Staff";
  front.drawText("Role", { x: labelX, y: metaY - 8.5, size: 5.5, font: bold, color: muted });
  front.drawText(": " + truncate(roleText, font, 5.5, 56), { x: valX, y: metaY - 8.5, size: 5.5, font, color: navy });

  const deptSection = options.employee.section ? `${options.employee.department || "Staff"} / ${options.employee.section}` : (options.employee.department || "General");
  front.drawText("Dept", { x: labelX, y: metaY - 17, size: 5.5, font: bold, color: muted });
  front.drawText(": " + truncate(deptSection, font, 5.5, 56), { x: valX, y: metaY - 17, size: 5.5, font, color: navy });

  front.drawText("Store", { x: labelX, y: metaY - 25.5, size: 5.5, font: bold, color: muted });
  front.drawText(": " + (options.employee.location ?? "—"), { x: valX, y: metaY - 25.5, size: 5.5, font, color: navy });

  front.drawText("Mobile", { x: labelX, y: metaY - 34, size: 5, font: bold, color: muted });
  front.drawText(": " + (options.employee.mobile || "—"), { x: valX, y: metaY - 34, size: 5, font, color: navy });

  // Compact Scannable Unique QR Code on Front Side (Bottom Corner)
  const smallQrSize = 28;
  const qrBoxX = w - smallQrSize - 12;
  const qrBoxY = 12;
  front.drawRectangle({
    x: qrBoxX - 1.5,
    y: qrBoxY - 1.5,
    width: smallQrSize + 3,
    height: smallQrSize + 3,
    color: rgb(1, 1, 1),
    borderColor: rgb(0.85, 0.88, 0.92),
    borderWidth: 0.5,
  });
  front.drawImage(qr, { x: qrBoxX, y: qrBoxY, width: smallQrSize, height: smallQrSize });

  // BACK PAGE:
  // 4 Core Values
  centered(back, "INNOVATE   ·   SUPPORT   ·   OPTIMIZE   ·   GROW", h - 50, 4.8, bold, navy);
  back.drawLine({ start: { x: 20, y: h - 54 }, end: { x: w - 20, y: h - 54 }, thickness: 0.75, color: red });

  // Full High-Res QR Code on Back
  const qrSize = 75;
  const qrY = h - 62 - qrSize;
  back.drawImage(qr, { x: (w - qrSize) / 2, y: qrY, width: qrSize, height: qrSize });

  // QR Metadata
  centered(back, "Employee ID: " + options.employee.employeeCode, qrY - 11, 7, bold, navy);
  if (options.employee.mobile) {
    centered(back, "Mobile: " + options.employee.mobile, qrY - 19, 5.5, font, muted);
  }
  centered(back, "BSC Textiles Private Limited", qrY - 29, 6.5, bold, navy);
  centered(back, "Davanagere  |  Shivamogga  |  Belagavi", qrY - 37, 5, font, muted);

  // Bottom navy footer with red top accent border & diagonal accent
  back.drawRectangle({ x: 0, y: 0, width: w, height: 18, color: navy });
  back.drawLine({ start: { x: 0, y: 18 }, end: { x: w, y: 18 }, thickness: 1.5, color: red });
  back.drawSvgPath("M 20 20 L 0 20 L 20 0 Z", { x: w - 20, y: 0, color: red });
  centered(back, "TECHNOLOGY FOR A BRIGHTER TOMORROW", 6.5, 5, bold, rgb(1, 1, 1));

  return doc.save();
}

async function embedPhoto(doc: PDFDocument, photo: Buffer) {
  const { buffer, extension } = await exportPhoto(photo);
  return extension === "jpeg" ? doc.embedJpg(buffer) : doc.embedPng(buffer);
}
