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

export async function createRejectedRecordDossierPdf(options: {
  company: string;
  companyAddress: string;
  registration: {
    referenceNo: string;
    fullName: string;
    fatherName: string;
    motherName?: string | null;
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
  page.drawText(options.company.toUpperCase(), {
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
  const generatedStamp = `Ref: ${reg.referenceNo}  |  Generated: ${new Date().toLocaleDateString("en-IN")}`;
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
  page.drawText(`Rejection Timestamp: ${rejDate}    |    Reviewed By: ${rejBy}`, {
    x: margin + 12,
    y: y - 32,
    size: 8,
    font,
    color: muted,
  });

  const reasonSnippet = `Reason: ${reg.rejectionReason || "Verification criteria not met"}`;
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
        ["Father's Name", reg.fatherName],
        ["Mother's Name", reg.motherName || "—"],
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
    page.drawText(sec.title, { x: margin + 8, y: y - 11, size: 8, font: bold, color: navy });
    y -= 26;

    for (const [label, val] of sec.rows) {
      page.drawText(label, { x: margin + 8, y, size: 8, font, color: muted });
      const safeVal = val.length > 75 ? `${val.slice(0, 72)}...` : val;
      page.drawText(safeVal, { x: margin + 160, y, size: 8, font: bold, color: navy });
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
      page.drawText(`- ${docItem.title}: ${docItem.fileName}`, { x: margin + 8, y, size: 7.5, font, color: navy });
      y -= 13;
    }
  }

  // Official Signature Block
  y = 100;
  page.drawLine({ start: { x: margin, y }, end: { x: margin + 180, y }, thickness: 0.8, color: muted });
  page.drawText("HR Reviewer / Authority Signature", { x: margin, y: y - 12, size: 7.5, font: bold, color: navy });
  page.drawText(`Name: ${rejBy}`, { x: margin, y: y - 22, size: 7, font, color: muted });

  page.drawLine({ start: { x: width - margin - 180, y }, end: { x: width - margin, y }, thickness: 0.8, color: muted });
  page.drawText("BSC Textiles Compliance & Audit Seal", { x: width - margin - 180, y: y - 12, size: 7.5, font: bold, color: navy });
  page.drawText("Statutory HR Audit Dossier", { x: width - margin - 180, y: y - 22, size: 7, font, color: muted });

  // Confidential Footer
  page.drawLine({ start: { x: margin, y: 36 }, end: { x: width - margin, y: 36 }, thickness: 0.5, color: borderLight });
  page.drawText(`${options.company} — Official Rejection Audit Dossier (Confidential)`, {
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

export async function createEmployeeCardPdf(options: {
  company: string;
  side?: "front" | "back" | "both";
  employee: {
    employeeCode: string;
    fullName: string;
    designation: string | null;
    department?: string | null;
    section?: string | null;
    role?: string | null;
    location: string | null;
    locationCode?: string | null;
    storePhone?: string | null;
    storeAddress?: string | null;
    bloodGroup: string | null;
    mobile: string;
    emergencyContactPhone?: string | null;
    permanentAddress?: string | null;
    validity?: string | null;
  };
  qrPng: Buffer;
  photo?: Buffer | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const serif = await doc.embedFont(StandardFonts.TimesRomanBoldItalic);
  const w = (54 * 72) / 25.4; // 153.07 pt (CR80 standard 54mm)
  const h = (85.6 * 72) / 25.4; // 242.65 pt (CR80 standard 85.6mm)
  const navy = rgb(0.04, 0.14, 0.25); // #0a2440
  const red = rgb(0.82, 0.08, 0.12); // #d1141f
  const muted = rgb(0.4, 0.46, 0.54); // #64748b
  const borderLight = rgb(0.86, 0.9, 0.94); // #dbe1e8

  const sideMode = options.side ?? "both";
  const front = sideMode === "back" ? null : doc.addPage([w, h]);
  const back = sideMode === "front" ? null : doc.addPage([w, h]);

  function centered(page: typeof front, value: string, y: number, size: number, face = font, color = navy) {
    if (!page) return;
    const text = value || "-";
    const fitted = Math.min(size, (w - 14) / Math.max(1, face.widthOfTextAtSize(text, 1)));
    page.drawText(text, { x: (w - face.widthOfTextAtSize(text, fitted)) / 2, y, size: fitted, font: face, color });
  }

  // Official logo
  const logoBytes = await loadLogoPng();
  const logo = logoBytes ? await doc.embedPng(logoBytes) : null;
  const logoW = 68;
  const logoH = logoW / BRAND_ASSETS.aspect;

  // Background and corner accents
  for (const page of [front, back]) {
    if (!page) continue;
    page.drawRectangle({ x: 0, y: 0, width: w, height: h, color: rgb(1, 1, 1) });
    // Top-left angled geometric accent (Navy & Red stripes matching official brand design)
    page.drawSvgPath("M 0 0 L 44 0 L 0 44 Z", { x: 0, y: h, color: navy });
    page.drawSvgPath("M 0 34 L 34 0 L 39 0 L 0 39 Z", { x: 0, y: h, color: red });

    // Bottom-right modern geometric corner accents
    page.drawSvgPath("M 38 38 L 0 38 L 38 0 Z", { x: w - 38, y: 0, color: navy });
    page.drawSvgPath("M 38 10 L 10 38 L 5 38 L 38 5 Z", { x: w - 38, y: 0, color: red });

    // Logo header
    if (logo) {
      page.drawImage(logo, { x: (w - logoW) / 2, y: h - 8 - logoH, width: logoW, height: logoH });
    } else {
      centered(page, "BSC TEXTILES", h - 26, 11, bold, red);
      centered(page, "SINCE 1938", h - 34, 4.5, font, muted);
    }
  }

  // QR Code Image
  const qr = await doc.embedPng(options.qrPng);

  // =========================================================================
  // FRONT PAGE: EMPLOYEE INFORMATION (NO DEPARTMENT, NO SLOGANS)
  // =========================================================================
  if (front) {
    // Photo frame positioned cleanly below logo & 'SINCE 1938' without overlap
    const photoW = 64, photoH = 74;
    const photoX = (w - photoW) / 2;
    const photoY = h - 49 - photoH;
    front.drawRectangle({
      x: photoX - 1.5,
      y: photoY - 1.5,
      width: photoW + 3,
      height: photoH + 3,
      borderColor: borderLight,
      borderWidth: 1,
      color: rgb(0.96, 0.97, 0.99),
    });

    if (options.photo && options.photo.length > 100) {
      try {
        const photo = await embedPhoto(doc, options.photo);
        front.drawImage(photo, { x: photoX, y: photoY, width: photoW, height: photoH });
      } catch {
        // Fallback initials
      }
    } else {
      const initials = options.employee.fullName.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("") || "BSC";
      centered(front, initials, photoY + (photoH / 2) - 8, 20, bold, rgb(0.5, 0.6, 0.7));
    }

    // Name & Official Designation below photo
    const nameY = photoY - 12;
    centered(front, options.employee.fullName, nameY, 10, bold, navy);
    centered(front, options.employee.designation ?? options.employee.role ?? "Staff Member", nameY - 9, 6.8, bold, muted);

    // Red accent divider line
    front.drawLine({ start: { x: (w - 44) / 2, y: nameY - 14.5 }, end: { x: (w + 44) / 2, y: nameY - 14.5 }, thickness: 0.85, color: red });

    // Key-Value Information: ID, Mobile, Blood Group (if available), Validity (if configured)
    let metaY = nameY - 24;
    const labelX = 18, valX = 62;
    const rowStep = 10;

    front.drawText("ID", { x: labelX, y: metaY, size: 6.5, font: bold, color: navy });
    front.drawText(": " + options.employee.employeeCode, { x: valX, y: metaY, size: 6.5, font: bold, color: navy });
    metaY -= rowStep;

    front.drawText("Mobile", { x: labelX, y: metaY, size: 6, font: bold, color: muted });
    front.drawText(": " + (options.employee.mobile || "-"), { x: valX, y: metaY, size: 6, font, color: navy });
    metaY -= rowStep;

    if (options.employee.bloodGroup) {
      front.drawText("Blood Group", { x: labelX, y: metaY, size: 6, font: bold, color: muted });
      front.drawText(": " + options.employee.bloodGroup, { x: valX, y: metaY, size: 6, font: bold, color: red });
      metaY -= rowStep;
    }

    if (options.employee.validity) {
      front.drawText("Valid Thru", { x: labelX, y: metaY, size: 6, font: bold, color: muted });
      front.drawText(": " + options.employee.validity, { x: valX, y: metaY, size: 6, font, color: navy });
    }
  }

  // =========================================================================
  // BACK PAGE: EMPLOYEE CONTACT, ADDRESS, EMERGENCY, SMALL QR & STORE CONTACT
  // =========================================================================
  if (back) {
    back.drawLine({ start: { x: 18, y: h - 46 }, end: { x: w - 18, y: h - 46 }, thickness: 0.75, color: red });

    const leftX = 14;
    const maxTextW = w - 28;
    let curY = h - 58;

    // 1. Employee Mobile Number
    back.drawText("EMPLOYEE MOBILE", { x: leftX, y: curY, size: 4.8, font: bold, color: muted });
    curY -= 7.5;
    back.drawText(options.employee.mobile || "-", { x: leftX, y: curY, size: 6.8, font: bold, color: navy });
    curY -= 12;

    // 2. Employee Permanent Residential Address
    back.drawText("PERMANENT ADDRESS", { x: leftX, y: curY, size: 4.8, font: bold, color: muted });
    curY -= 7.5;
    const addrText = (options.employee.permanentAddress || "-").trim();
    const addrWords = addrText.split(/\s+/);
    const addrLines: string[] = [];
    let currentLine = "";
    for (const word of addrWords) {
      const test = currentLine ? `${currentLine} ${word}` : word;
      if (font.widthOfTextAtSize(test, 5.4) <= maxTextW) {
        currentLine = test;
      } else {
        if (currentLine) addrLines.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) addrLines.push(currentLine);

    for (const line of addrLines.slice(0, 4)) {
      back.drawText(line, { x: leftX, y: curY, size: 5.4, font, color: navy });
      curY -= 7;
    }
    curY -= 6;

    // 3. Emergency Contact Number
    back.drawText("EMERGENCY CONTACT", { x: leftX, y: curY, size: 4.8, font: bold, color: muted });
    curY -= 7.5;
    back.drawText(options.employee.emergencyContactPhone || "-", { x: leftX, y: curY, size: 6.8, font: bold, color: red });
    curY -= 10;

    // 4. Branch Address immediately before the QR Code
    const locName = (options.employee.location || "Davangere").trim();
    const locCode = (options.employee.locationCode || "").toUpperCase();
    let branchTitle = `BSC Textiles – ${locName}`;
    let branchAddr = options.employee.storeAddress || "";
    if (!branchAddr) {
      if (locCode === "BLG" || locCode === "BEL" || locName.toLowerCase().includes("belagavi") || locName.toLowerCase().includes("belgaum")) {
        branchTitle = "BSC Textiles – Belagavi";
        branchAddr = "1st Gate Road, Tilakwadi, Belagavi – 590006, Karnataka, India.";
      } else if (locCode === "SHV" || locCode === "SHI" || locName.toLowerCase().includes("shivamogga") || locName.toLowerCase().includes("shimoga")) {
        branchTitle = "BSC Textiles – Shivamogga";
        branchAddr = "Parekh Vinayak Mall area, BH Road, Shivamogga, Karnataka, India.";
      } else {
        branchTitle = "BSC Textiles – Davangere";
        branchAddr = "Medical College Road, MCC B Block, Kuvempu Nagar, Davangere – 577004, Karnataka, India.";
      }
    }
    back.drawText(branchTitle, { x: leftX, y: curY, size: 4.8, font: bold, color: navy });
    curY -= 6;
    const bWords = branchAddr.split(/\s+/);
    let bLine = "";
    const bLines: string[] = [];
    for (const wItem of bWords) {
      const test = bLine ? `${bLine} ${wItem}` : wItem;
      if (font.widthOfTextAtSize(test, 4.4) <= maxTextW) bLine = test;
      else { if (bLine) bLines.push(bLine); bLine = wItem; }
    }
    if (bLine) bLines.push(bLine);
    for (const bl of bLines.slice(0, 2)) {
      back.drawText(bl, { x: leftX, y: curY, size: 4.4, font, color: muted });
      curY -= 5.5;
    }

    // 5. Small QR Code at the bottom
    const qrSize = 34;
    const qrY = 26;
    back.drawRectangle({
      x: (w - qrSize) / 2 - 2,
      y: qrY - 2,
      width: qrSize + 4,
      height: qrSize + 4,
      color: rgb(1, 1, 1),
      borderColor: borderLight,
      borderWidth: 0.5,
    });
    back.drawImage(qr, { x: (w - qrSize) / 2, y: qrY, width: qrSize, height: qrSize });

    // Store Contact Number at the bottom
    if (options.employee.storePhone) {
      centered(back, `Store Contact: ${options.employee.storePhone}`, 14, 5.2, bold, navy);
    }
  }

  return doc.save();
}

async function embedPhoto(doc: PDFDocument, photo: Buffer) {
  const { buffer, extension } = await exportPhoto(photo);
  return extension === "jpeg" ? doc.embedJpg(buffer) : doc.embedPng(buffer);
}
