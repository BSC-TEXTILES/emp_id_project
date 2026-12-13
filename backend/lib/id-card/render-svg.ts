import { ACTION_ICON_PATHS, BLEED_H, BLEED_W, CARD, COLORS, PT_TO_MM, type ActionIconKind, type FontKey, type Op } from "./artwork";

/**
 * Renders the card operation list as a standalone SVG (millimetre units).
 * Images must be data: URIs so the SVG also works as an <img> source and can
 * be rasterised on a canvas (PNG export) without external requests.
 */

export type SvgImages = { logo?: string | null; photo?: string | null };

export type SvgOptions = {
  /** "print": full bleed with the die-line guide. "finished": the card as it looks after die-cutting. */
  mode?: "print" | "finished";
  /** Show the pink die-punch guide (print mode only). */
  guides?: boolean;
  title?: string;
};

const FONT_FAMILY: Record<FontKey, { family: string; weight: number; style: string }> = {
  sans: { family: "Helvetica, Arial, 'Liberation Sans', 'Nimbus Sans', sans-serif", weight: 400, style: "normal" },
  sansBold: { family: "Helvetica, Arial, 'Liberation Sans', 'Nimbus Sans', sans-serif", weight: 700, style: "normal" },
  sansBoldItalic: { family: "Helvetica, Arial, 'Liberation Sans', 'Nimbus Sans', sans-serif", weight: 700, style: "italic" },
  serifBold: { family: "'Times New Roman', Times, 'Liberation Serif', 'Nimbus Roman', serif", weight: 700, style: "normal" },
};

function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const n = (v: number) => Number(v.toFixed(3));

function qrPath(size: number, data: Uint8Array): string {
  const parts: string[] = [];
  for (let row = 0; row < size; row++) {
    let col = 0;
    while (col < size) {
      if (data[row * size + col]) {
        const start = col;
        while (col < size && data[row * size + col]) col++;
        parts.push(`M${start} ${row}h${col - start}v1h-${col - start}z`);
      } else {
        col++;
      }
    }
  }
  return parts.join("");
}

export function renderCardSvg(ops: Op[], images: SvgImages, options: SvgOptions = {}): string {
  const mode = options.mode ?? "print";
  const showGuides = mode === "print" && options.guides !== false;
  const defs: string[] = [];
  const body: string[] = [];
  let clipId = 0;

  for (const op of ops) {
    switch (op.t) {
      case "rect":
        body.push(`<rect x="${n(op.x)}" y="${n(op.y)}" width="${n(op.w)}" height="${n(op.h)}" fill="${op.fill}"/>`);
        break;
      case "path":
        body.push(
          op.x === 0 && op.y === 0 && op.scale === 1
            ? `<path d="${op.d}" fill="${op.fill}"/>`
            : `<path d="${op.d}" fill="${op.fill}" transform="translate(${n(op.x)} ${n(op.y)}) scale(${op.scale})"/>`,
        );
        break;
      case "circle":
        body.push(`<circle cx="${n(op.cx)}" cy="${n(op.cy)}" r="${n(op.r)}" fill="${op.fill}"/>`);
        break;
      case "ellipse": {
        let clip = "";
        if (op.clipCircle) {
          const id = `c${++clipId}`;
          defs.push(`<clipPath id="${id}"><circle cx="${n(op.clipCircle.cx)}" cy="${n(op.clipCircle.cy)}" r="${n(op.clipCircle.r)}"/></clipPath>`);
          clip = ` clip-path="url(#${id})"`;
        }
        body.push(`<ellipse cx="${n(op.cx)}" cy="${n(op.cy)}" rx="${n(op.rx)}" ry="${n(op.ry)}" fill="${op.fill}"${clip}/>`);
        break;
      }
      case "strokeRect":
        body.push(`<rect x="${n(op.x)}" y="${n(op.y)}" width="${n(op.w)}" height="${n(op.h)}" fill="none" stroke="${op.stroke}" stroke-width="${op.width}"/>`);
        break;
      case "line":
        body.push(`<line x1="${n(op.x1)}" y1="${n(op.y1)}" x2="${n(op.x2)}" y2="${n(op.y2)}" stroke="${op.stroke}" stroke-width="${op.width}"/>`);
        break;
      case "text": {
        const first = FONT_FAMILY[op.runs[0].font];
        const spans = op.runs
          .map((run) => {
            const f = FONT_FAMILY[run.font];
            const attrs = run.font === op.runs[0].font ? "" : ` font-weight="${f.weight}" font-style="${f.style}" font-family="${f.family}"`;
            return `<tspan${attrs}>${esc(run.text)}</tspan>`;
          })
          .join("");
        body.push(
          `<text x="${n(op.x)}" y="${n(op.y)}" font-family="${first.family}" font-weight="${first.weight}" font-style="${first.style}" font-size="${n(op.size * PT_TO_MM)}" fill="${op.fill}" text-anchor="${op.anchor}" xml:space="preserve">${spans}</text>`,
        );
        break;
      }
      case "image": {
        const href = images[op.key];
        if (!href) break;
        let clip = "";
        if (op.clipCircle) {
          const id = `c${++clipId}`;
          defs.push(`<clipPath id="${id}"><circle cx="${n(op.clipCircle.cx)}" cy="${n(op.clipCircle.cy)}" r="${n(op.clipCircle.r)}"/></clipPath>`);
          clip = ` clip-path="url(#${id})"`;
        }
        body.push(
          `<image href="${href}" x="${n(op.x)}" y="${n(op.y)}" width="${n(op.w)}" height="${n(op.h)}" preserveAspectRatio="xMidYMid slice"${clip}/>`,
        );
        break;
      }
      case "qr": {
        const module = op.size / op.modules.size;
        body.push(
          `<path d="${qrPath(op.modules.size, op.modules.data)}" fill="${op.fill}" shape-rendering="crispEdges" transform="translate(${n(op.x)} ${n(op.y)}) scale(${n(module)})"/>`,
        );
        break;
      }
      case "qrPlaceholder":
        body.push(
          `<rect x="${n(op.x)}" y="${n(op.y)}" width="${n(op.size)}" height="${n(op.size)}" fill="#F8FAFC" stroke="#94A3B8" stroke-width="0.2" stroke-dasharray="0.8 0.6"/>` +
            `<text x="${n(op.x + op.size / 2)}" y="${n(op.y + op.size / 2 + 0.6)}" font-family="${FONT_FAMILY.sansBold.family}" font-weight="700" font-size="1.7" fill="#64748B" text-anchor="middle">QR NOT ISSUED</text>`,
        );
        break;
      case "actionIcon": {
        const iconSize = op.r * 1.28;
        const iconScale = iconSize / 24;
        const ix = op.cx - iconSize / 2;
        const iy = op.cy - iconSize / 2;
        const pathD = ACTION_ICON_PATHS[op.kind];
        const colorByKind: Record<ActionIconKind, string> = {
          instagram: "#E1306C",
          facebook: "#1877F2",
          employee_login: COLORS.navy,
        };
        const glyph =
          op.kind === "facebook"
            ? `<circle cx="${n(op.cx)}" cy="${n(op.cy)}" r="${n(op.r * 0.88)}" fill="#1877F2"/>` +
              `<path d="${pathD}" fill="#FFFFFF" transform="translate(${n(ix)} ${n(iy)}) scale(${n(iconScale)})"/>`
            : `<path d="${pathD}" fill="${colorByKind[op.kind]}" transform="translate(${n(ix)} ${n(iy)}) scale(${n(iconScale)})"/>`;
        body.push(
          `<a href="${esc(op.url)}" target="_blank" rel="noopener noreferrer">` +
            `<title>${esc(op.label)}</title>` +
            `<circle cx="${n(op.cx)}" cy="${n(op.cy)}" r="${n(op.r)}" fill="#FFFFFF" stroke="${COLORS.navy}" stroke-width="0.22"/>` +
            glyph +
            `</a>`,
        );
        break;
      }
      case "guide":
        if (showGuides) {
          body.push(`<path d="${op.d}" fill="none" stroke="${op.stroke}" stroke-width="${op.width}" data-guide="die-punch"/>`);
        }
        break;
    }
  }

  const B = CARD.bleed;
  let viewBox = `0 0 ${BLEED_W} ${BLEED_H}`;
  let width = BLEED_W;
  let height = BLEED_H;
  let wrapperOpen = "";
  let wrapperClose = "";
  if (mode === "finished") {
    viewBox = `${B} ${B} ${CARD.trimW} ${CARD.trimH}`;
    width = CARD.trimW;
    height = CARD.trimH;
    defs.push(
      `<clipPath id="trim"><rect x="${B}" y="${B}" width="${CARD.trimW}" height="${CARD.trimH}" rx="${CARD.cornerRadius}" ry="${CARD.cornerRadius}"/></clipPath>`,
    );
    wrapperOpen = `<g clip-path="url(#trim)">`;
    wrapperClose = `</g>`;
  }

  const title = options.title ? `<title>${esc(options.title)}</title>` : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="${viewBox}" data-card-mode="${mode}">` +
    title +
    (defs.length ? `<defs>${defs.join("")}</defs>` : "") +
    wrapperOpen +
    body.join("") +
    wrapperClose +
    `</svg>`
  );
}

export { COLORS };
