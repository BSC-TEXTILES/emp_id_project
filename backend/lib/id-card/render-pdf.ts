import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFOperator,
  PDFOperatorNames,
  PDFString,
  StandardFonts,
  appendBezierCurve,
  clip,
  closePath,
  cmyk,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  type Color,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";
import { ACTION_ICON_PATHS, BLEED_H, BLEED_W, CARD, COLORS, type ActionIconKind, type CardSide, type Circle, type FontKey, type Op } from "./artwork";

/**
 * Print-ready PDF output of the BSC ID card (vector artwork, standard fonts,
 * real physical size). Layouts:
 *  - "press": one page per side; trim 55 × 85 mm + 3 mm bleed + crop marks,
 *    TrimBox/BleedBox set, die-punch outline on a non-printing layer.
 *  - "card":  page is exactly the finished 55 × 85 mm card (direct-to-card printers, browser print).
 *  - "sheet": A4 sheets with up to 9 actual-size cards; each front sheet is
 *    followed by its back sheet, mirrored for long-edge duplex printing.
 */

export type PdfLayout = "press" | "card" | "sheet";

export type PdfCard = {
  label: string;
  front: Op[];
  back: Op[];
  photo: { bytes: Uint8Array; kind: "jpeg" | "png" } | null;
};

export type PdfOptions = {
  layout?: PdfLayout;
  sides?: "both" | "front" | "back";
  logoPng?: Uint8Array | null;
  title?: string;
};

const MM = 72 / 25.4;
const SLUG = 9; // mm of paper outside the bleed for crop marks (press layout)
const A4 = { w: 210, h: 297 };
const SHEET_COLS = 3;
const SHEET_ROWS = 3;

function hex(color: string): Color {
  const v = color.replace("#", "");
  return rgb(parseInt(v.slice(0, 2), 16) / 255, parseInt(v.slice(2, 4), 16) / 255, parseInt(v.slice(4, 6), 16) / 255);
}

/** Black text, QR and marks print on the black plate only. */
function ink(color: string): Color {
  return color.toUpperCase() === COLORS.ink ? cmyk(0, 0, 0, 1) : hex(color);
}

type Fonts = Record<FontKey, PDFFont>;

type Ctx = {
  doc: PDFDocument;
  fonts: Fonts;
  logo: PDFImage | null;
  dieLayer: PDFRef;
};

function circleOps(cx: number, cy: number, r: number) {
  const k = 0.5522847498 * r;
  return [
    moveTo(cx + r, cy),
    appendBezierCurve(cx + r, cy + k, cx + k, cy + r, cx, cy + r),
    appendBezierCurve(cx - k, cy + r, cx - r, cy + k, cx - r, cy),
    appendBezierCurve(cx - r, cy - k, cx - k, cy - r, cx, cy - r),
    appendBezierCurve(cx + k, cy - r, cx + r, cy - k, cx + r, cy),
    closePath(),
  ];
}

/** Registers the non-printing "Die-punch guide" optional content layer. */
function createDieLayer(doc: PDFDocument): PDFRef {
  const ctx = doc.context;
  const ocg = ctx.register(
    ctx.obj({
      Type: "OCG",
      Name: PDFString.of("Die-punch guide (non-printing)"),
      Usage: {
        Print: { PrintState: "OFF" },
        View: { ViewState: "ON" },
        Export: { ExportState: "OFF" },
      },
    }),
  );
  doc.catalog.set(
    PDFName.of("OCProperties"),
    ctx.obj({
      OCGs: [ocg],
      D: {
        Name: PDFString.of("BSC ID card"),
        Order: [ocg],
        ON: [ocg],
        AS: [
          { Event: "Print", OCGs: [ocg], Category: ["Print"] },
          { Event: "View", OCGs: [ocg], Category: ["View"] },
        ],
      },
    }),
  );
  return ocg;
}

function addUriLinkAnnotation(page: PDFPage, rect: [number, number, number, number], uri: string) {
  if (!uri || !/^https?:\/\//i.test(uri)) return;
  const pdfCtx = page.doc.context;
  const annot = pdfCtx.register(
    pdfCtx.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: rect,
      Border: [0, 0, 0],
      A: {
        Type: "Action",
        S: "URI",
        URI: PDFString.of(uri),
      },
    }),
  );
  const existing = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  if (existing) {
    existing.push(annot);
  } else {
    page.node.set(PDFName.of("Annots"), pdfCtx.obj([annot]));
  }
}

function attachLayer(page: PDFPage, layer: PDFRef) {
  page.node.normalize();
  const { Resources } = page.node.normalizedEntries();
  Resources.set(PDFName.of("Properties"), page.doc.context.obj({ OCDie: layer }));
}

/**
 * Draws one card side with the top-left of its bleed box at (leftMm, topMm)
 * measured from the page's top-left corner.
 */
function drawSide(page: PDFPage, ctx: Ctx, ops: Op[], photo: PDFImage | null, leftMm: number, topMm: number, withGuides: boolean) {
  const pageH = page.getHeight();
  const X = (mm: number) => (leftMm + mm) * MM;
  const Y = (mm: number) => pageH - (topMm + mm) * MM;

  // Keep the artwork inside its own bleed box (cards abut on sheets).
  page.pushOperators(
    pushGraphicsState(),
    moveTo(X(0), Y(0)),
    lineTo(X(BLEED_W), Y(0)),
    lineTo(X(BLEED_W), Y(BLEED_H)),
    lineTo(X(0), Y(BLEED_H)),
    closePath(),
    clip(),
    endPath(),
  );

  const guides: Op[] = [];
  for (const op of ops) {
    switch (op.t) {
      case "rect":
        page.drawRectangle({ x: X(op.x), y: Y(op.y + op.h), width: op.w * MM, height: op.h * MM, color: hex(op.fill) });
        break;
      case "strokeRect":
        page.drawRectangle({ x: X(op.x), y: Y(op.y + op.h), width: op.w * MM, height: op.h * MM, borderColor: hex(op.stroke), borderWidth: op.width * MM });
        break;
      case "path":
        page.drawSvgPath(op.d, { x: X(op.x), y: Y(op.y), scale: op.scale * MM, color: hex(op.fill) });
        break;
      case "circle":
        page.drawCircle({ x: X(op.cx), y: Y(op.cy), size: op.r * MM, color: hex(op.fill) });
        break;
      case "ellipse":
        if (op.clipCircle) clipToCircle(page, op.clipCircle, X, Y);
        page.drawEllipse({ x: X(op.cx), y: Y(op.cy), xScale: op.rx * MM, yScale: op.ry * MM, color: hex(op.fill) });
        if (op.clipCircle) page.pushOperators(popGraphicsState());
        break;
      case "line":
        page.drawLine({ start: { x: X(op.x1), y: Y(op.y1) }, end: { x: X(op.x2), y: Y(op.y2) }, thickness: op.width * MM, color: hex(op.stroke) });
        break;
      case "text": {
        const total = op.runs.reduce((w, r) => w + ctx.fonts[r.font].widthOfTextAtSize(r.text, op.size), 0);
        let x = X(op.x) - (op.anchor === "middle" ? total / 2 : 0);
        for (const run of op.runs) {
          const font = ctx.fonts[run.font];
          page.drawText(run.text, { x, y: Y(op.y), size: op.size, font, color: ink(op.fill) });
          x += font.widthOfTextAtSize(run.text, op.size);
        }
        break;
      }
      case "image": {
        const image = op.key === "logo" ? ctx.logo : photo;
        if (!image) break;
        if (op.clipCircle) clipToCircle(page, op.clipCircle, X, Y);
        // Cover-fit without distortion.
        const scale = Math.max(op.w / image.width, op.h / image.height);
        const w = image.width * scale;
        const h = image.height * scale;
        page.drawImage(image, { x: X(op.x + (op.w - w) / 2), y: Y(op.y + (op.h + h) / 2), width: w * MM, height: h * MM });
        if (op.clipCircle) page.pushOperators(popGraphicsState());
        break;
      }
      case "qr": {
        const m = op.size / op.modules.size;
        const color = ink(op.fill);
        const { size, data } = op.modules;
        for (let row = 0; row < size; row++) {
          let col = 0;
          while (col < size) {
            if (!data[row * size + col]) {
              col++;
              continue;
            }
            const start = col;
            while (col < size && data[row * size + col]) col++;
            page.drawRectangle({ x: X(op.x + start * m), y: Y(op.y + (row + 1) * m), width: (col - start) * m * MM, height: m * MM, color });
          }
        }
        break;
      }
      case "qrPlaceholder":
        page.drawRectangle({ x: X(op.x), y: Y(op.y + op.size), width: op.size * MM, height: op.size * MM, borderColor: rgb(0.58, 0.64, 0.72), borderWidth: 0.5, borderDashArray: [2, 1.5] });
        break;
      case "actionIcon": {
        const iconSize = op.r * 1.28;
        const iconScale = (iconSize / 24) * MM;
        const ix = op.cx - iconSize / 2;
        const iy = op.cy - iconSize / 2;
        const colorByKind: Record<ActionIconKind, string> = {
          instagram: "#E1306C",
          facebook: "#1877F2",
          employee_login: COLORS.navy,
        };
        page.drawCircle({
          x: X(op.cx),
          y: Y(op.cy),
          size: op.r * MM,
          color: hex("#FFFFFF"),
          borderColor: hex(COLORS.navy),
          borderWidth: 0.22 * MM,
        });
        if (op.kind === "facebook") {
          page.drawCircle({
            x: X(op.cx),
            y: Y(op.cy),
            size: op.r * 0.88 * MM,
            color: hex("#1877F2"),
          });
          page.drawSvgPath(ACTION_ICON_PATHS.facebook, {
            x: X(ix),
            y: Y(iy),
            scale: iconScale,
            color: hex("#FFFFFF"),
          });
        } else {
          page.drawSvgPath(ACTION_ICON_PATHS[op.kind], {
            x: X(ix),
            y: Y(iy),
            scale: iconScale,
            color: hex(colorByKind[op.kind]),
          });
        }
        addUriLinkAnnotation(page, [X(op.cx - op.r), Y(op.cy + op.r), X(op.cx + op.r), Y(op.cy - op.r)], op.url);
        break;
      }
      case "guide":
        guides.push(op);
        break;
    }
  }
  page.pushOperators(popGraphicsState());

  if (withGuides) {
    page.pushOperators(PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [PDFName.of("OC"), PDFName.of("OCDie")]));
    for (const g of guides) {
      if (g.t !== "guide") continue;
      page.drawSvgPath(g.d, { x: X(0), y: Y(0), scale: MM, borderColor: hex(g.stroke), borderWidth: 0.25 });
    }
    page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent));
  }
}

function clipToCircle(page: PDFPage, c: Circle, X: (mm: number) => number, Y: (mm: number) => number) {
  page.pushOperators(pushGraphicsState(), ...circleOps(X(c.cx), Y(c.cy), c.r * MM), clip(), endPath());
}

/** Crop marks at the trim corners, kept outside the bleed. */
function cropMarks(page: PDFPage, trimLeft: number, trimTop: number, trimW: number, trimH: number, edges = { left: true, right: true, top: true, bottom: true }) {
  const pageH = page.getHeight();
  const color = cmyk(0, 0, 0, 1);
  const off = CARD.bleed + 0.5; // start just outside the bleed
  const len = 4.5;
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    page.drawLine({ start: { x: x1 * MM, y: pageH - y1 * MM }, end: { x: x2 * MM, y: pageH - y2 * MM }, thickness: 0.25, color });
  const xs = [trimLeft, trimLeft + trimW];
  const ys = [trimTop, trimTop + trimH];
  for (const x of xs) {
    if (edges.top) line(x, trimTop - off, x, trimTop - off - len);
    if (edges.bottom) line(x, trimTop + trimH + off, x, trimTop + trimH + off + len);
  }
  for (const y of ys) {
    if (edges.left) line(trimLeft - off, y, trimLeft - off - len, y);
    if (edges.right) line(trimLeft + trimW + off, y, trimLeft + trimW + off + len, y);
  }
}

async function embedPhoto(doc: PDFDocument, photo: PdfCard["photo"]): Promise<PDFImage | null> {
  if (!photo) return null;
  try {
    return photo.kind === "jpeg" ? await doc.embedJpg(photo.bytes) : await doc.embedPng(photo.bytes);
  } catch {
    return null;
  }
}

export async function renderCardsPdf(cards: PdfCard[], options: PdfOptions = {}): Promise<Uint8Array> {
  const layout = options.layout ?? "press";
  const sides: CardSide[] = options.sides === "front" ? ["front"] : options.sides === "back" ? ["back"] : ["front", "back"];
  const doc = await PDFDocument.create();
  doc.setTitle(options.title ?? "BSC Employee ID Card");
  doc.setCreator("BSC Textiles HRMS");
  doc.setProducer("BSC Textiles HRMS (pdf-lib)");
  const fonts: Fonts = {
    sans: await doc.embedFont(StandardFonts.Helvetica),
    sansBold: await doc.embedFont(StandardFonts.HelveticaBold),
    sansBoldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
    serifBold: await doc.embedFont(StandardFonts.TimesRomanBold),
  };
  const logo = options.logoPng ? await doc.embedPng(options.logoPng).catch(() => null) : null;
  const ctx: Ctx = { doc, fonts, logo, dieLayer: createDieLayer(doc) };
  const photos = await Promise.all(cards.map((c) => embedPhoto(doc, c.photo)));
  const small = fonts.sans;

  if (layout === "press" || layout === "card") {
    cards.forEach((card, i) => {
      for (const side of sides) {
        if (layout === "card") {
          const page = doc.addPage([CARD.trimW * MM, CARD.trimH * MM]);
          drawSide(page, ctx, card[side], photos[i], -CARD.bleed, -CARD.bleed, false);
          continue;
        }
        const w = BLEED_W + 2 * SLUG;
        const h = BLEED_H + 2 * SLUG;
        const page = doc.addPage([w * MM, h * MM]);
        attachLayer(page, ctx.dieLayer);
        page.setBleedBox(SLUG * MM, SLUG * MM, BLEED_W * MM, BLEED_H * MM);
        page.setTrimBox((SLUG + CARD.bleed) * MM, (SLUG + CARD.bleed) * MM, CARD.trimW * MM, CARD.trimH * MM);
        drawSide(page, ctx, card[side], photos[i], SLUG, SLUG, true);
        cropMarks(page, SLUG + CARD.bleed, SLUG + CARD.bleed, CARD.trimW, CARD.trimH);
        const info = `${card.label} - ${side.toUpperCase()} - trim 55 x 85 mm, bleed 3 mm - pink outline = die-punch guide (non-printing layer)`;
        const size = Math.min(4.5, ((w - 6) * MM) / small.widthOfTextAtSize(info, 1));
        page.drawText(info, { x: 3 * MM, y: 2.2 * MM, size, font: small, color: cmyk(0, 0, 0, 0.7) });
      }
    });
  } else {
    // A4 sheets: cards at actual size, bleed boxes abutting.
    const gridW = SHEET_COLS * BLEED_W;
    const gridH = SHEET_ROWS * BLEED_H;
    const marginX = (A4.w - gridW) / 2;
    const marginY = (A4.h - gridH) / 2;
    const perSheet = SHEET_COLS * SHEET_ROWS;
    for (let start = 0; start < cards.length; start += perSheet) {
      const batch = cards.slice(start, start + perSheet);
      for (const side of sides) {
        const page = doc.addPage([A4.w * MM, A4.h * MM]);
        attachLayer(page, ctx.dieLayer);
        batch.forEach((card, j) => {
          const row = Math.floor(j / SHEET_COLS);
          const colFront = j % SHEET_COLS;
          // Backs are mirrored left-to-right so they line up after a long-edge flip.
          const col = side === "back" && sides.length === 2 ? SHEET_COLS - 1 - colFront : colFront;
          const left = marginX + col * BLEED_W;
          const top = marginY + row * BLEED_H;
          drawSide(page, ctx, card[side], photos[start + j], left, top, true);
          cropMarks(page, left + CARD.bleed, top + CARD.bleed, CARD.trimW, CARD.trimH, {
            left: col === 0,
            right: col === SHEET_COLS - 1,
            top: row === 0,
            bottom: row === SHEET_ROWS - 1 || j + SHEET_COLS >= batch.length,
          });
        });
        const sheetNo = Math.floor(start / perSheet) + 1;
        const info = `BSC ID cards - sheet ${sheetNo} ${side.toUpperCase()} - print at 100% (actual size), no scaling - cards 55 x 85 mm with 3 mm bleed${side === "back" && sides.length === 2 ? " - mirrored for long-edge duplex" : ""}`;
        page.drawText(info, { x: marginX * MM, y: 5 * MM, size: 6, font: small, color: cmyk(0, 0, 0, 0.7) });
      }
    }
  }

  return doc.save();
}
