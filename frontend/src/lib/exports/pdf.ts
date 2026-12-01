import { PDFDocument, PDFFont, rgb, StandardFonts } from "pdf-lib";
import QRCode from "qrcode";

const BRAND = rgb(0.11, 0.27, 0.53);
const BRAND_LIGHT = rgb(0.94, 0.97, 1);
const TEXT = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.39, 0.45, 0.55);
const BORDER = rgb(0.85, 0.89, 0.94);

export type PdfColumn = { header: string; width: number };

function truncate(value: unknown, font: PDFFont, size: number, maxWidth: number): string {
  const text = value == null ? "" : String(value);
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
      const img = options.photo[0] === 0x89 ? await doc.embedPng(options.photo) : await doc.embedJpg(options.photo);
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
        [emp.guardianRelation === "HUSBAND" ? "Husband Name" : "Father Name", emp.fatherName],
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
    location: string | null;
    bloodGroup: string | null;
    mobile: string;
  };
  qrPng: Buffer;
  photo?: Buffer | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const cardW = 420;
  const cardH = 260;
  const x0 = (595 - cardW) / 2;
  const y0 = 470;

  page.drawText(options.company, { x: x0, y: y0 + cardH + 24, size: 14, font: bold, color: TEXT });
  page.drawText("Employee Identity Card", { x: x0, y: y0 + cardH + 10, size: 9, font, color: MUTED });

  page.drawRectangle({ x: x0, y: y0, width: cardW, height: cardH, color: rgb(1, 1, 1), borderColor: BORDER, borderWidth: 1 });
  page.drawRectangle({ x: x0, y: y0 + cardH - 46, width: cardW, height: 46, color: BRAND });
  page.drawText(options.company.toUpperCase(), { x: x0 + 16, y: y0 + cardH - 24, size: 13, font: bold, color: rgb(1, 1, 1) });
  page.drawText("EMPLOYEE IDENTITY CARD", { x: x0 + 16, y: y0 + cardH - 38, size: 6.5, font, color: rgb(0.82, 0.89, 1) });

  if (options.photo) {
    try {
      const img = options.photo[0] === 0x89 ? await doc.embedPng(options.photo) : await doc.embedJpg(options.photo);
      page.drawImage(img, { x: x0 + 16, y: y0 + 62, width: 92, height: 112 });
      page.drawRectangle({ x: x0 + 16, y: y0 + 62, width: 92, height: 112, borderColor: BORDER, borderWidth: 1 });
    } catch {
      /* skip unsupported photo */
    }
  } else {
    page.drawRectangle({ x: x0 + 16, y: y0 + 62, width: 92, height: 112, color: rgb(0.96, 0.98, 1), borderColor: BORDER, borderWidth: 1 });
    page.drawText("PHOTO", { x: x0 + 46, y: y0 + 114, size: 8, font, color: MUTED });
  }

  let ty = y0 + 158;
  page.drawText(options.employee.fullName, { x: x0 + 122, y: ty, size: 14, font: bold, color: TEXT });
  ty -= 18;
  page.drawText(options.employee.designation ?? "—", { x: x0 + 122, y: ty, size: 9, font, color: BRAND });
  ty -= 16;
  const details: [string, string][] = [
    ["Employee ID", options.employee.employeeCode],
    ["Department", options.employee.department ?? "—"],
    ["Location", options.employee.location ?? "—"],
    ["Blood group", options.employee.bloodGroup ?? "—"],
    ["Mobile", options.employee.mobile],
  ];
  for (const [label, value] of details) {
    page.drawText(`${label}:`, { x: x0 + 122, y: ty, size: 7, font, color: MUTED });
    page.drawText(value, { x: x0 + 190, y: ty, size: 7.5, font: bold, color: TEXT });
    ty -= 13;
  }

  const qrImage = await doc.embedPng(options.qrPng);
  page.drawImage(qrImage, { x: x0 + cardW - 106, y: y0 + 66, width: 88, height: 88 });
  page.drawText("SCAN TO VERIFY", { x: x0 + cardW - 104, y: y0 + 54, size: 5.5, font, color: MUTED });

  page.drawRectangle({ x: x0, y: y0, width: cardW, height: 30, color: BRAND_LIGHT });
  page.drawText("Property of BSC Textiles. If found, please return to the nearest showroom.", {
    x: x0 + 16,
    y: y0 + 11,
    size: 6.5,
    font,
    color: BRAND,
  });

  page.drawText("Cut along the border and laminate. QR codes are employee-specific and revocable.", {
    x: x0,
    y: y0 - 24,
    size: 7.5,
    font,
    color: MUTED,
  });
  return doc.save();
}
