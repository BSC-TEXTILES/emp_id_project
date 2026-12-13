import QRCode from "qrcode";
import { StandardFontEmbedder, StandardFonts } from "pdf-lib";

/**
 * BSC ID card artwork (reference: "BSC_ID card_Artwork", 5.5 cm × 8.5 cm).
 *
 * Geometry was measured from the supplied artwork (pink die-punch line =
 * finished 55 × 85 mm trim) and colours were sampled from it. All coordinates
 * are millimetres from the top-left corner of the bleed box; the trim box sits
 * BLEED mm inside it. Both the PDF and the SVG renderers draw the operation
 * list built here, so the on-screen preview and the print file are identical.
 */

export const CARD = {
  trimW: 55,
  trimH: 85,
  bleed: 3,
  /** Corner radius of the die-punch (CR80 standard radius). */
  cornerRadius: 3.18,
  /** Text and QR stay at least this far inside the trim line. */
  safeMargin: 3,
} as const;

export const BLEED_W = CARD.trimW + 2 * CARD.bleed; // 61 mm
export const BLEED_H = CARD.trimH + 2 * CARD.bleed; // 91 mm

/** Colours sampled from the artwork. */
export const COLORS = {
  white: "#FFFFFF",
  red: "#EE3223",
  wave: "#F1623E",
  navy: "#192E7C",
  logoTile: "#FEF228",
  ink: "#231F20",
  photoRing: "#BCBDC0",
  placeholderBg: "#848586",
  placeholderFigure: "#98999C",
  signatureLine: "#A7A9AC",
  dieLine: "#E7318A",
} as const;

/** Positions on the finished (trim) card, in mm from its top-left corner. */
const T = {
  redTop: 37.0,
  navyTop: 81.2,
  logoTile: { x: 16.7, y: 5.65, w: 21.6, h: 13.6 },
  logoW: 17.4,
  /** Thin white frame inset inside the yellow tile. */
  logoFrame: { inset: 0.55, width: 0.22 },
  tagline: { y: 21.5, width: 20.3 },
  photo: { cx: 27.5, cy: 41.1, outerR: 15.0, ring: 0.65 },
  name: { y: 60.5, size: 9, min: 5.5 },
  designation: { y: 63.6, size: 6, min: 4.2 },
  employeeId: { y: 78.0, size: 7.6, min: 5 },
  back: {
    textX: 10.3,
    textMaxW: 25.0,
    bloodY: 11.95,
    emergencyLabelY: 16.3,
    emergencyY: 19.6,
    signatureY: 29.55,
    signatureX2: 34.0,
    signatoryY: 32.4,
    textSize: 7,
    qr: { x: 37.0, y: 6.0, size: 15.0 },
    qrLabelY: 24.3,
    qrCodeY: 26.7,
    redX: 8.0,
    redMaxW: 44,
    foundY: 43.8,
    companyY: 48.8,
    addressY: 52.2,
    lineGap: 2.8,
    websiteY: 77.6,
  },
};

/** The two orange swooshes of the artwork (trim coordinates; they run into the right bleed). */
export const WAVE_PATHS = [
  // Long swoosh: tail at lower left, arching over and leaving through the lower right.
  "M 13.5 73.6 C 19 70.3 25 67.2 31.5 66.4 C 38 65.7 48 67.2 58.6 68.6 L 58.6 72.7 C 51 72.0 46 70.9 40 70.0 C 34 69.1 28 69.6 13.5 73.6 Z",
  // Short swoosh: tail dips under the long one, rises to a crest and leaves through the upper right.
  "M 35.5 72.6 C 39 69.5 43.5 65.6 50 64.4 C 53.5 63.9 56.5 64.4 58.6 64.9 L 58.6 67.4 C 55.5 66.9 52.5 66.6 49.5 66.8 C 44.5 67.3 40 69.5 35.5 72.6 Z",
];

/** Material Design "call" glyph (Apache-2.0), 24-unit box. */
const PHONE_ICON =
  "M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z";

/** Official vector icons (24-unit viewBox) for Instagram, Facebook, and BSC Employee ID Card Login. */
export const ACTION_ICON_PATHS = {
  instagram:
    "M7.8 2h8.4C19.4 2 22 4.6 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8C4.6 22 2 19.4 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2m-.2 2A3.6 3.6 0 0 0 4 7.6v8.8C4 18.39 5.61 20 7.6 20h8.8a3.6 3.6 0 0 0 3.6-3.6V7.6C20 5.61 18.39 4 16.4 4H7.6m9.65 1.5a1.25 1.25 0 0 1 1.25 1.25A1.25 1.25 0 0 1 17.25 8 1.25 1.25 0 0 1 16 6.75a1.25 1.25 0 0 1 1.25-1.25M12 7a5 5 0 0 1 5 5 5 5 0 0 1-5 5 5 5 0 0 1-5-5 5 5 0 0 1 5-5m0 2a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3Z",
  facebook:
    "M15.12 5.32H17V2.14A26.11 26.11 0 0 0 14.26 2c-2.72 0-4.58 1.66-4.58 4.7v2.62H6.61v3.56h3.07V22h3.68v-9.12h3.06l.46-3.56h-3.52V7.05c0-1.05.28-1.73 1.76-1.73z",
  employee_login:
    "M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm0 2v10h16V7H4zm4.5 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm-3 6.5c0-1.1 1.5-1.75 3-1.75s3 .65 3 1.75V16h-6v-.5zM13 10h5v1.5h-5V10zm0 3h4v1.5h-4V13z",
} as const;

export type ActionIconKind = keyof typeof ACTION_ICON_PATHS;

export type FontKey = "sans" | "sansBold" | "sansBoldItalic" | "serifBold";

export type TextRun = { text: string; font: FontKey };

export type Op =
  | { t: "rect"; x: number; y: number; w: number; h: number; fill: string }
  | { t: "path"; d: string; x: number; y: number; scale: number; fill: string }
  | { t: "circle"; cx: number; cy: number; r: number; fill: string }
  | { t: "ellipse"; cx: number; cy: number; rx: number; ry: number; fill: string; clipCircle?: Circle }
  | { t: "strokeRect"; x: number; y: number; w: number; h: number; stroke: string; width: number }
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; stroke: string; width: number }
  | { t: "text"; x: number; y: number; runs: TextRun[]; size: number; fill: string; anchor: "start" | "middle" }
  | { t: "image"; key: "logo" | "photo"; x: number; y: number; w: number; h: number; clipCircle?: Circle }
  | { t: "qr"; x: number; y: number; size: number; modules: QrModules; fill: string }
  | { t: "qrPlaceholder"; x: number; y: number; size: number }
  | { t: "actionIcon"; kind: ActionIconKind; cx: number; cy: number; r: number; url: string; label: string }
  /** Production guide (die-punch outline): never part of the printed artwork. */
  | { t: "guide"; d: string; stroke: string; width: number };

export type Circle = { cx: number; cy: number; r: number };
export type QrModules = { size: number; data: Uint8Array };

export type CardSide = "front" | "back";

export type CardData = {
  employeeCode: string;
  fullName: string;
  designation: string;
  bloodGroup: string;
  emergencyPhone: string;
  /** Digital profile URL encoded in the QR. Null when no active QR exists. */
  profileUrl: string | null;
  hasPhoto: boolean;
  returnAddress: { name: string; lines: string[]; phone: string };
  website: string;
  socialActions?: Array<{ kind: ActionIconKind; url: string; label: string }>;
};

/* ------------------------------------------------------------------ */
/* Text metrics (Helvetica / Times — the PDF fonts; Arial is metric-compatible) */
/* ------------------------------------------------------------------ */

// StandardFonts values are the standard-14 font names the embedder expects.
type EmbedderFont = Parameters<typeof StandardFontEmbedder.for>[0];
const embedder = (font: StandardFonts) => StandardFontEmbedder.for(font as unknown as EmbedderFont);
const EMBEDDERS: Record<FontKey, StandardFontEmbedder> = {
  sans: embedder(StandardFonts.Helvetica),
  sansBold: embedder(StandardFonts.HelveticaBold),
  sansBoldItalic: embedder(StandardFonts.HelveticaBoldOblique),
  serifBold: embedder(StandardFonts.TimesRomanBold),
};

export const PT_TO_MM = 25.4 / 72;

const encodable = new Map<string, boolean>();

/** Replaces characters the standard PDF fonts cannot encode (WinAnsi) so text never fails to render. */
export function printable(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFC")) {
    let ok = encodable.get(ch);
    if (ok === undefined) {
      try {
        EMBEDDERS.sans.widthOfTextAtSize(ch, 10);
        ok = true;
      } catch {
        ok = false;
      }
      encodable.set(ch, ok);
    }
    if (ok) out += ch;
    else if (/[\p{Cf}\p{Zs}]/u.test(ch)) out += ch === " " ? " " : ""; // invisible formatting characters
    else out += ch.normalize("NFD").replace(/[^\x20-\x7e]/g, "") || "?";
  }
  return out.replace(/\s+/g, " ").trim();
}

export function textWidthMm(runs: TextRun[], sizePt: number): number {
  return runs.reduce((sum, run) => sum + EMBEDDERS[run.font].widthOfTextAtSize(run.text, sizePt), 0) * PT_TO_MM;
}

/** Largest size ≤ preferred (and ≥ min) at which the text fits maxWidth mm. */
export function fitSize(runs: TextRun[], preferredPt: number, maxWidthMm: number, minPt: number): number {
  const width = textWidthMm(runs, preferredPt);
  if (width <= maxWidthMm) return preferredPt;
  return Math.max(minPt, Math.floor(((preferredPt * maxWidthMm) / width) * 20) / 20);
}

/** Greedy word wrap at a fixed size. */
export function wrapText(text: string, font: FontKey, sizePt: number, maxWidthMm: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (!line || textWidthMm([{ text: candidate, font }], sizePt) <= maxWidthMm) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/* ------------------------------------------------------------------ */
/* Formatting                                                           */
/* ------------------------------------------------------------------ */

/** "O+" → "O+ve", "AB-" → "AB-ve" (as printed on the artwork). */
export function formatBloodGroup(value: string | null | undefined): string {
  const raw = (value ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!raw) return "";
  const m = raw.match(/^(A|B|AB|O)(\+|-)(VE)?$/);
  if (m) return `${m[1]}${m[2]}ve`;
  const word = raw.match(/^(A|B|AB|O)(POSITIVE|NEGATIVE|POS|NEG)$/);
  if (word) return `${word[1]}${word[2].startsWith("P") ? "+" : "-"}ve`;
  return (value ?? "").trim();
}

/** Indian mobile numbers are printed as "+91 9876543210". */
export function formatPhone(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+91 ${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+91 ${digits.slice(2)}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91 ${digits.slice(1)}`;
  return raw;
}

export function qrModules(url: string): QrModules {
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
  return { size: qr.modules.size, data: Uint8Array.from(qr.modules.data as ArrayLike<number>) };
}

/** Rounded rectangle as an SVG path (used for the die line and bleed corners). */
export function roundedRectPath(x: number, y: number, w: number, h: number, r: { tl?: number; tr?: number; br?: number; bl?: number }): string {
  const k = 0.5522847498;
  const tl = r.tl ?? 0, tr = r.tr ?? 0, br = r.br ?? 0, bl = r.bl ?? 0;
  const f = (n: number) => Number(n.toFixed(4));
  const parts = [`M ${f(x + tl)} ${f(y)}`, `L ${f(x + w - tr)} ${f(y)}`];
  if (tr) parts.push(`C ${f(x + w - tr + tr * k)} ${f(y)} ${f(x + w)} ${f(y + tr - tr * k)} ${f(x + w)} ${f(y + tr)}`);
  parts.push(`L ${f(x + w)} ${f(y + h - br)}`);
  if (br) parts.push(`C ${f(x + w)} ${f(y + h - br + br * k)} ${f(x + w - br + br * k)} ${f(y + h)} ${f(x + w - br)} ${f(y + h)}`);
  parts.push(`L ${f(x + bl)} ${f(y + h)}`);
  if (bl) parts.push(`C ${f(x + bl - bl * k)} ${f(y + h)} ${f(x)} ${f(y + h - bl + bl * k)} ${f(x)} ${f(y + h - bl)}`);
  parts.push(`L ${f(x)} ${f(y + tl)}`);
  if (tl) parts.push(`C ${f(x)} ${f(y + tl - tl * k)} ${f(x + tl - tl * k)} ${f(y)} ${f(x + tl)} ${f(y)}`);
  parts.push("Z");
  return parts.join(" ");
}

/* ------------------------------------------------------------------ */
/* Layout                                                               */
/* ------------------------------------------------------------------ */

const B = CARD.bleed;
const CX = B + CARD.trimW / 2;

function background(): Op[] {
  return [
    { t: "rect", x: 0, y: 0, w: BLEED_W, h: BLEED_H, fill: COLORS.white },
    { t: "rect", x: 0, y: B + T.redTop, w: BLEED_W, h: T.navyTop - T.redTop + 0.01, fill: COLORS.red },
    ...WAVE_PATHS.map((d): Op => ({ t: "path", d, x: B, y: B, scale: 1, fill: COLORS.wave })),
    {
      t: "path",
      d: roundedRectPath(0, B + T.navyTop, BLEED_W, BLEED_H - (B + T.navyTop), { bl: 2.6, br: 2.6 }),
      x: 0,
      y: 0,
      scale: 1,
      fill: COLORS.navy,
    },
  ];
}

function dieLine(): Op {
  return {
    t: "guide",
    d: roundedRectPath(B, B, CARD.trimW, CARD.trimH, {
      tl: CARD.cornerRadius,
      tr: CARD.cornerRadius,
      br: CARD.cornerRadius,
      bl: CARD.cornerRadius,
    }),
    stroke: COLORS.dieLine,
    width: 0.1,
  };
}

function centeredText(text: string, font: FontKey, y: number, size: number, min: number, maxW: number, fill: string): Op | null {
  const clean = printable(text);
  if (!clean) return null;
  const runs = [{ text: clean, font }];
  return { t: "text", x: CX, y: B + y, runs, size: fitSize(runs, size, maxW, min), fill, anchor: "middle" };
}

export function buildFront(data: CardData): Op[] {
  const ops: Op[] = background();
  const tile = T.logoTile;
  ops.push({ t: "rect", x: B + tile.x, y: B + tile.y, w: tile.w, h: tile.h, fill: COLORS.logoTile });
  const fr = T.logoFrame;
  ops.push({ t: "strokeRect", x: B + tile.x + fr.inset, y: B + tile.y + fr.inset, w: tile.w - 2 * fr.inset, h: tile.h - 2 * fr.inset, stroke: COLORS.white, width: fr.width });
  const logoH = T.logoW / (1210 / 667);
  ops.push({
    t: "image",
    key: "logo",
    x: B + tile.x + (tile.w - T.logoW) / 2,
    y: B + tile.y + (tile.h - logoH) / 2,
    w: T.logoW,
    h: logoH,
  });
  const taglineRuns: TextRun[] = [{ text: "THE COMPLETE FAMILY STORE", font: "sansBold" }];
  const taglineSize = Math.min(4.6, (4.6 * T.tagline.width) / textWidthMm(taglineRuns, 4.6));
  ops.push({ t: "text", x: CX, y: B + T.tagline.y, runs: taglineRuns, size: taglineSize, fill: COLORS.ink, anchor: "middle" });

  const p = T.photo;
  const inner: Circle = { cx: B + p.cx, cy: B + p.cy, r: p.outerR - p.ring };
  ops.push({ t: "circle", cx: B + p.cx, cy: B + p.cy, r: p.outerR, fill: COLORS.photoRing });
  if (data.hasPhoto) {
    ops.push({ t: "image", key: "photo", x: inner.cx - inner.r, y: inner.cy - inner.r, w: inner.r * 2, h: inner.r * 2, clipCircle: inner });
  } else {
    // The artwork's neutral avatar, used only when no photograph is on file.
    ops.push({ t: "circle", cx: inner.cx, cy: inner.cy, r: inner.r, fill: COLORS.placeholderBg });
    ops.push({ t: "circle", cx: inner.cx, cy: inner.cy - 3.0, r: 5.2, fill: COLORS.placeholderFigure });
    ops.push({ t: "ellipse", cx: inner.cx, cy: inner.cy + 13.6, rx: 10.6, ry: 9.4, fill: COLORS.placeholderFigure, clipCircle: inner });
  }

  const maxW = CARD.trimW - 2 * (CARD.safeMargin + 1);
  for (const op of [
    centeredText(data.fullName.toUpperCase(), "sansBold", T.name.y, T.name.size, T.name.min, maxW, COLORS.white),
    centeredText(data.designation.toUpperCase(), "sansBold", T.designation.y, T.designation.size, T.designation.min, maxW, COLORS.white),
    centeredText(`EMPLOYEE ID: ${data.employeeCode.toUpperCase()}`, "sansBold", T.employeeId.y, T.employeeId.size, T.employeeId.min, maxW, COLORS.white),
  ]) {
    if (op) ops.push(op);
  }
  ops.push(dieLine());
  return ops;
}

export function buildBack(data: CardData): Op[] {
  const ops: Op[] = background();
  const b = T.back;
  const leftRuns = (y: number, runs: TextRun[]) => {
    const cleaned = runs.map((r) => ({ ...r, text: printable(r.text) }));
    // Keep trailing spaces between label and value.
    cleaned.forEach((r, i) => {
      if (i < runs.length - 1 && /\s$/.test(runs[i].text)) r.text += " ";
    });
    ops.push({ t: "text", x: B + b.textX, y: B + y, runs: cleaned, size: fitSize(cleaned, b.textSize, b.textMaxW, 4.5), fill: COLORS.ink, anchor: "start" });
  };
  leftRuns(b.bloodY, [
    { text: "Blood Group: ", font: "sans" },
    { text: formatBloodGroup(data.bloodGroup) || "—", font: "sansBold" },
  ]);
  leftRuns(b.emergencyLabelY, [{ text: "Emergency Contact No.:", font: "sans" }]);
  leftRuns(b.emergencyY, [{ text: formatPhone(data.emergencyPhone) || "—", font: "sansBold" }]);
  ops.push({ t: "line", x1: B + b.textX, y1: B + b.signatureY, x2: B + b.signatureX2, y2: B + b.signatureY, stroke: COLORS.signatureLine, width: 0.12 });
  leftRuns(b.signatoryY, [{ text: "Authorised signatory", font: "sans" }]);

  // QR code: right-hand side of the white area, inside the safe margin, with
  // the white card itself as the quiet zone.
  const q = b.qr;
  if (data.profileUrl) {
    ops.push({ t: "qr", x: B + q.x, y: B + q.y, size: q.size, modules: qrModules(data.profileUrl), fill: COLORS.ink });
  } else {
    ops.push({ t: "qrPlaceholder", x: B + q.x, y: B + q.y, size: q.size });
  }
  const qrCx = B + q.x + q.size / 2;
  const labelRuns: TextRun[] = [{ text: "SCAN TO VERIFY", font: "sansBold" }];
  ops.push({ t: "text", x: qrCx, y: B + b.qrLabelY, runs: labelRuns, size: fitSize(labelRuns, 4.4, q.size, 3.2), fill: COLORS.ink, anchor: "middle" });
  const codeRuns: TextRun[] = [{ text: printable(data.employeeCode.toUpperCase()), font: "sans" }];
  ops.push({ t: "text", x: qrCx, y: B + b.qrCodeY, runs: codeRuns, size: fitSize(codeRuns, 4.6, q.size + 1, 3), fill: COLORS.ink, anchor: "middle" });

  // Return address on the red band.
  const foundRuns: TextRun[] = [{ text: "If found, please return this card to the address below:", font: "sansBoldItalic" }];
  ops.push({ t: "text", x: B + b.redX, y: B + b.foundY, runs: foundRuns, size: fitSize(foundRuns, 3.8, 39.5, 3), fill: COLORS.white, anchor: "start" });
  const companyRuns: TextRun[] = [{ text: printable(data.returnAddress.name.toUpperCase()), font: "serifBold" }];
  ops.push({ t: "text", x: B + b.redX, y: B + b.companyY, runs: companyRuns, size: fitSize(companyRuns, 9.6, 42, 6.5), fill: COLORS.white, anchor: "start" });

  let size = 6;
  let lines: string[] = [];
  const sourceLines = data.returnAddress.lines.map(printable).filter(Boolean);
  for (; size >= 4.6; size -= 0.2) {
    lines = sourceLines.flatMap((l) => wrapText(l, "sans", size, b.redMaxW));
    if (lines.length <= 3) break;
  }
  lines = lines.slice(0, 3);
  let y = b.addressY;
  for (const line of lines) {
    ops.push({ t: "text", x: B + b.redX, y: B + y, runs: [{ text: line, font: "sans" }], size, fill: COLORS.white, anchor: "start" });
    y += b.lineGap;
  }
  const phone = printable(data.returnAddress.phone);
  if (phone) {
    const iconSize = 2.3;
    ops.push({ t: "path", d: PHONE_ICON, x: B + b.redX - 0.15, y: B + y - iconSize + 0.25, scale: iconSize / 24, fill: COLORS.white });
    ops.push({ t: "text", x: B + b.redX + iconSize + 0.5, y: B + y, runs: [{ text: phone, font: "sans" }], size: 6, fill: COLORS.white, anchor: "start" });
  }

  // Clickable social & employee-login icons placed cleanly in the white zone below
  // the QR code (x 37..52, y 30..34.4), clear of signature, QR, and wave artwork.
  const actions = data.socialActions ?? [];
  if (actions.length > 0) {
    const gap = 5.4;
    const totalW = (actions.length - 1) * gap;
    const startX = qrCx - totalW / 2;
    const iconY = B + 32.2;
    const iconR = 2.0;
    actions.forEach((act, idx) => {
      ops.push({
        t: "actionIcon",
        kind: act.kind,
        cx: startX + idx * gap,
        cy: iconY,
        r: iconR,
        url: act.url,
        label: act.label,
      });
    });
  }

  const site = centeredText(data.website, "sansBold", b.websiteY, 7.6, 5, CARD.trimW - 2 * CARD.safeMargin, COLORS.white);
  if (site) ops.push(site);
  ops.push(dieLine());
  return ops;
}

export function buildSide(data: CardData, side: CardSide): Op[] {
  return side === "front" ? buildFront(data) : buildBack(data);
}
