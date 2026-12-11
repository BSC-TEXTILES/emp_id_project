import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import { HttpError } from "../http";
import { STORAGE_ROOT } from "../storage";

export type ImageCategory =
  | "STANDARD"
  | "MODERN"
  | "HIGH_EFFICIENCY"
  | "ANIMATED"
  | "PROFESSIONAL"
  | "VECTOR"
  | "ICON"
  | "RAW";

export interface ImageFormatSpec {
  format: string;
  extensions: string[];
  mimeTypes: string[];
  category: ImageCategory;
  supportsAnimation: boolean;
  isVector: boolean;
  isRaw: boolean;
  label: string;
}

export const SUPPORTED_IMAGE_FORMATS: Record<string, ImageFormatSpec> = {
  jpg: {
    format: "jpg",
    extensions: ["jpg", "jpeg"],
    mimeTypes: ["image/jpeg", "image/pjpeg"],
    category: "STANDARD",
    supportsAnimation: false,
    isVector: false,
    isRaw: false,
    label: "JPEG",
  },
  png: {
    format: "png",
    extensions: ["png"],
    mimeTypes: ["image/png"],
    category: "STANDARD",
    supportsAnimation: false,
    isVector: false,
    isRaw: false,
    label: "PNG",
  },
  apng: {
    format: "apng",
    extensions: ["apng", "png"],
    mimeTypes: ["image/apng", "image/png"],
    category: "ANIMATED",
    supportsAnimation: true,
    isVector: false,
    isRaw: false,
    label: "Animated PNG",
  },
  bmp: {
    format: "bmp",
    extensions: ["bmp", "dib"],
    mimeTypes: ["image/bmp", "image/x-ms-bmp"],
    category: "STANDARD",
    supportsAnimation: false,
    isVector: false,
    isRaw: false,
    label: "Bitmap (BMP)",
  },
  webp: {
    format: "webp",
    extensions: ["webp"],
    mimeTypes: ["image/webp"],
    category: "MODERN",
    supportsAnimation: true,
    isVector: false,
    isRaw: false,
    label: "WebP",
  },
  avif: {
    format: "avif",
    extensions: ["avif"],
    mimeTypes: ["image/avif"],
    category: "MODERN",
    supportsAnimation: true,
    isVector: false,
    isRaw: false,
    label: "AVIF",
  },
  heic: {
    format: "heic",
    extensions: ["heic"],
    mimeTypes: ["image/heic", "image/heic-sequence"],
    category: "HIGH_EFFICIENCY",
    supportsAnimation: false,
    isVector: false,
    isRaw: false,
    label: "HEIC",
  },
  heif: {
    format: "heif",
    extensions: ["heif"],
    mimeTypes: ["image/heif", "image/heif-sequence"],
    category: "HIGH_EFFICIENCY",
    supportsAnimation: false,
    isVector: false,
    isRaw: false,
    label: "HEIF",
  },
  gif: {
    format: "gif",
    extensions: ["gif"],
    mimeTypes: ["image/gif"],
    category: "ANIMATED",
    supportsAnimation: true,
    isVector: false,
    isRaw: false,
    label: "GIF",
  },
  tiff: {
    format: "tiff",
    extensions: ["tiff", "tif"],
    mimeTypes: ["image/tiff", "image/x-tiff"],
    category: "PROFESSIONAL",
    supportsAnimation: false,
    isVector: false,
    isRaw: false,
    label: "TIFF",
  },
  svg: {
    format: "svg",
    extensions: ["svg"],
    mimeTypes: ["image/svg+xml"],
    category: "VECTOR",
    supportsAnimation: false,
    isVector: true,
    isRaw: false,
    label: "SVG Vector",
  },
  ico: {
    format: "ico",
    extensions: ["ico"],
    mimeTypes: ["image/x-icon", "image/vnd.microsoft.icon"],
    category: "ICON",
    supportsAnimation: false,
    isVector: false,
    isRaw: false,
    label: "ICO Icon",
  },
  dng: {
    format: "dng",
    extensions: ["dng"],
    mimeTypes: ["image/x-adobe-dng", "image/dng", "image/tiff"],
    category: "RAW",
    supportsAnimation: false,
    isVector: false,
    isRaw: true,
    label: "Adobe DNG RAW",
  },
  cr2: {
    format: "cr2",
    extensions: ["cr2"],
    mimeTypes: ["image/x-canon-cr2"],
    category: "RAW",
    supportsAnimation: false,
    isVector: false,
    isRaw: true,
    label: "Canon CR2 RAW",
  },
  cr3: {
    format: "cr3",
    extensions: ["cr3"],
    mimeTypes: ["image/x-canon-cr3"],
    category: "RAW",
    supportsAnimation: false,
    isVector: false,
    isRaw: true,
    label: "Canon CR3 RAW",
  },
  nef: {
    format: "nef",
    extensions: ["nef"],
    mimeTypes: ["image/x-nikon-nef"],
    category: "RAW",
    supportsAnimation: false,
    isVector: false,
    isRaw: true,
    label: "Nikon NEF RAW",
  },
  arw: {
    format: "arw",
    extensions: ["arw"],
    mimeTypes: ["image/x-sony-arw"],
    category: "RAW",
    supportsAnimation: false,
    isVector: false,
    isRaw: true,
    label: "Sony ARW RAW",
  },
  raf: {
    format: "raf",
    extensions: ["raf"],
    mimeTypes: ["image/x-fuji-raf"],
    category: "RAW",
    supportsAnimation: false,
    isVector: false,
    isRaw: true,
    label: "Fujifilm RAF RAW",
  },
  orf: {
    format: "orf",
    extensions: ["orf"],
    mimeTypes: ["image/x-olympus-orf"],
    category: "RAW",
    supportsAnimation: false,
    isVector: false,
    isRaw: true,
    label: "Olympus ORF RAW",
  },
  rw2: {
    format: "rw2",
    extensions: ["rw2"],
    mimeTypes: ["image/x-panasonic-rw2"],
    category: "RAW",
    supportsAnimation: false,
    isVector: false,
    isRaw: true,
    label: "Panasonic RW2 RAW",
  },
};

export const ALL_SUPPORTED_IMAGE_EXTENSIONS = Array.from(
  new Set(Object.values(SUPPORTED_IMAGE_FORMATS).flatMap((f) => f.extensions)),
);

export const ALL_SUPPORTED_IMAGE_MIMES = Array.from(
  new Set(Object.values(SUPPORTED_IMAGE_FORMATS).flatMap((f) => f.mimeTypes)),
);

export const DEFAULT_MAX_UNIVERSAL_IMAGE_BYTES =
  Number(process.env.MAX_UNIVERSAL_IMAGE_MB ?? 50) * 1024 * 1024;

export interface DetectedImageInfo {
  spec: ImageFormatSpec;
  extension: string;
  mimeType: string;
  isAnimated: boolean;
}

/**
 * Sanitizes an SVG buffer and rejects unsafe active content (scripts, event handlers,
 * javascript: URIs, foreignObject, iframe, object, embed).
 */
export function sanitizeSvg(buffer: Buffer): Buffer {
  if (buffer.includes(0x00)) {
    throw new HttpError(400, "Invalid SVG file: contains binary null bytes.");
  }
  const raw = buffer.toString("utf8").trim();
  if (!/<svg[\s>]/i.test(raw)) {
    throw new HttpError(400, "Invalid SVG file: missing <svg> root element.");
  }

  const normalizedForCheck = raw
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));

  const forbiddenPatterns: Array<{ pattern: RegExp; reason: string }> = [
    { pattern: /<script[\s>/]/i, reason: "SVG contains forbidden <script> tag." },
    { pattern: /<foreignObject[\s>/]/i, reason: "SVG contains forbidden <foreignObject> tag." },
    { pattern: /<iframe[\s>/]/i, reason: "SVG contains forbidden <iframe> tag." },
    { pattern: /<object[\s>/]/i, reason: "SVG contains forbidden <object> tag." },
    { pattern: /<embed[\s>/]/i, reason: "SVG contains forbidden <embed> tag." },
    { pattern: /<(?:animate|set|handler|listener)[\s>/]/i, reason: "SVG contains forbidden animation/scriptable element." },
    { pattern: /[\s/]on[a-z]+\s*=/i, reason: "SVG contains forbidden inline event handler attribute." },
    { pattern: /(?:href|xlink:href|src|attributeName)\s*=\s*["']?\s*(?:javascript|vbscript|data:text\/html):/i, reason: "SVG contains forbidden scriptable URI." },
  ];

  for (const check of forbiddenPatterns) {
    if (check.pattern.test(raw) || check.pattern.test(normalizedForCheck)) {
      throw new HttpError(400, `Unsafe SVG rejected: ${check.reason}`);
    }
  }

  // Strip XML processing instructions (e.g. <?xml-stylesheet ...?>) and HTML comments
  const cleaned = raw
    .replace(/<\?xml-stylesheet[\s\S]*?\?>/gi, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();

  return Buffer.from(cleaned, "utf8");
}

function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf(".");
  if (idx < 0) return "";
  return fileName.slice(idx + 1).trim().toLowerCase();
}

/**
 * Detects actual image format using magic bytes, container boxes, and file extension
 * (for TIFF-wrapped camera RAW formats).
 */
export function detectUniversalImageFormat(
  buffer: Buffer,
  fileName: string,
): DetectedImageInfo | null {
  if (!buffer || buffer.length < 4) return null;
  const ext = getFileExtension(fileName);

  // JPEG
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return {
      spec: SUPPORTED_IMAGE_FORMATS.jpg,
      extension: ext === "jpeg" ? "jpeg" : "jpg",
      mimeType: "image/jpeg",
      isAnimated: false,
    };
  }

  // PNG / APNG
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    // APNG files contain an `acTL` chunk before IDAT
    const isApng = buffer.includes(Buffer.from("acTL", "ascii"));
    const spec = isApng ? SUPPORTED_IMAGE_FORMATS.apng : SUPPORTED_IMAGE_FORMATS.png;
    return {
      spec,
      extension: isApng && ext === "apng" ? "apng" : "png",
      mimeType: isApng ? "image/apng" : "image/png",
      isAnimated: isApng,
    };
  }

  // GIF87a / GIF89a
  if (buffer.length >= 6) {
    const hdr = buffer.subarray(0, 6).toString("ascii");
    if (hdr === "GIF87a" || hdr === "GIF89a") {
      return {
        spec: SUPPORTED_IMAGE_FORMATS.gif,
        extension: "gif",
        mimeType: "image/gif",
        isAnimated: true,
      };
    }
  }

  // WebP (RIFF....WEBP)
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    const isAnimated = buffer.includes(Buffer.from("ANIM", "ascii"));
    return {
      spec: SUPPORTED_IMAGE_FORMATS.webp,
      extension: "webp",
      mimeType: "image/webp",
      isAnimated,
    };
  }

  // BMP (BM)
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return {
      spec: SUPPORTED_IMAGE_FORMATS.bmp,
      extension: "bmp",
      mimeType: "image/bmp",
      isAnimated: false,
    };
  }

  // ICO (00 00 01 00)
  if (buffer[0] === 0x00 && buffer[1] === 0x00 && buffer[2] === 0x01 && buffer[3] === 0x00) {
    return {
      spec: SUPPORTED_IMAGE_FORMATS.ico,
      extension: "ico",
      mimeType: "image/x-icon",
      isAnimated: false,
    };
  }

  // Fujifilm RAF
  if (buffer.length >= 16 && buffer.subarray(0, 15).toString("ascii") === "FUJIFILMCCD-RAW") {
    return {
      spec: SUPPORTED_IMAGE_FORMATS.raf,
      extension: "raf",
      mimeType: "image/x-fuji-raf",
      isAnimated: false,
    };
  }

  // ISO Base Media File Format (`ftyp`) -> AVIF, HEIC, HEIF, Canon CR3
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii");
    if (brand === "avif" || brand === "avis") {
      return {
        spec: SUPPORTED_IMAGE_FORMATS.avif,
        extension: "avif",
        mimeType: "image/avif",
        isAnimated: brand === "avis",
      };
    }
    if (brand === "crx ") {
      return {
        spec: SUPPORTED_IMAGE_FORMATS.cr3,
        extension: "cr3",
        mimeType: "image/x-canon-cr3",
        isAnimated: false,
      };
    }
    if (["heic", "heix", "hevc", "hevx"].includes(brand)) {
      return {
        spec: SUPPORTED_IMAGE_FORMATS.heic,
        extension: "heic",
        mimeType: "image/heic",
        isAnimated: false,
      };
    }
    if (["mif1", "msf1", "heif"].includes(brand)) {
      const isHeicExt = ext === "heic";
      return {
        spec: isHeicExt ? SUPPORTED_IMAGE_FORMATS.heic : SUPPORTED_IMAGE_FORMATS.heif,
        extension: isHeicExt ? "heic" : "heif",
        mimeType: isHeicExt ? "image/heic" : "image/heif",
        isAnimated: false,
      };
    }
  }

  // Canon CR2 (II*\0 + "CR" at offset 8)
  if (
    buffer.length >= 10 &&
    buffer[0] === 0x49 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x2a &&
    buffer[3] === 0x00 &&
    buffer.subarray(8, 10).toString("ascii") === "CR"
  ) {
    return {
      spec: SUPPORTED_IMAGE_FORMATS.cr2,
      extension: "cr2",
      mimeType: "image/x-canon-cr2",
      isAnimated: false,
    };
  }

  // Olympus ORF (IIRO)
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString("ascii") === "IIRO") {
    return {
      spec: SUPPORTED_IMAGE_FORMATS.orf,
      extension: "orf",
      mimeType: "image/x-olympus-orf",
      isAnimated: false,
    };
  }

  // Panasonic RW2 (IIU\0)
  if (buffer.length >= 4 && buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x55 && buffer[3] === 0x00) {
    return {
      spec: SUPPORTED_IMAGE_FORMATS.rw2,
      extension: "rw2",
      mimeType: "image/x-panasonic-rw2",
      isAnimated: false,
    };
  }

  // TIFF & TIFF-based RAWs (DNG, NEF, ARW)
  const isLittleTiff =
    buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00;
  const isBigTiff =
    buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a;
  if (isLittleTiff || isBigTiff) {
    if (ext === "dng") {
      return { spec: SUPPORTED_IMAGE_FORMATS.dng, extension: "dng", mimeType: "image/x-adobe-dng", isAnimated: false };
    }
    if (ext === "nef") {
      return { spec: SUPPORTED_IMAGE_FORMATS.nef, extension: "nef", mimeType: "image/x-nikon-nef", isAnimated: false };
    }
    if (ext === "arw") {
      return { spec: SUPPORTED_IMAGE_FORMATS.arw, extension: "arw", mimeType: "image/x-sony-arw", isAnimated: false };
    }
    if (ext === "cr2") {
      return { spec: SUPPORTED_IMAGE_FORMATS.cr2, extension: "cr2", mimeType: "image/x-canon-cr2", isAnimated: false };
    }
    return {
      spec: SUPPORTED_IMAGE_FORMATS.tiff,
      extension: ext === "tif" ? "tif" : "tiff",
      mimeType: "image/tiff",
      isAnimated: false,
    };
  }

  // SVG (text-based XML)
  const headText = buffer.subarray(0, Math.min(buffer.length, 1024)).toString("utf8").trimStart();
  if (
    headText.startsWith("<svg") ||
    (headText.startsWith("<?xml") && headText.toLowerCase().includes("<svg"))
  ) {
    return {
      spec: SUPPORTED_IMAGE_FORMATS.svg,
      extension: "svg",
      mimeType: "image/svg+xml",
      isAnimated: false,
    };
  }

  return null;
}

export interface ProcessedUniversalImage {
  originalBuffer: Buffer;
  thumbnailBuffer: Buffer | null;
  thumbnailExt: string | null;
  webpBuffer: Buffer | null;
  format: string;
  extension: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  fileSize: number;
  isAnimated: boolean;
}

export async function processUniversalImage(
  rawBuffer: Buffer,
  originalFileName: string,
  options?: { maxBytes?: number },
): Promise<ProcessedUniversalImage> {
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_UNIVERSAL_IMAGE_BYTES;
  if (!rawBuffer || rawBuffer.length === 0) {
    throw new HttpError(400, "Uploaded image file is empty.");
  }
  if (rawBuffer.length > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new HttpError(400, `Image exceeds the maximum allowed size of ${maxMb} MB.`);
  }

  const detected = detectUniversalImageFormat(rawBuffer, originalFileName);
  if (!detected) {
    throw new HttpError(
      400,
      `Unsupported or corrupted image file "${originalFileName}". Supported formats: ${ALL_SUPPORTED_IMAGE_EXTENSIONS.map((e) => e.toUpperCase()).join(", ")}.`,
    );
  }

  let finalOriginal = rawBuffer;
  let width: number | null = null;
  let height: number | null = null;
  let isAnimated = detected.isAnimated;
  let thumbnailBuffer: Buffer | null = null;
  let thumbnailExt: string | null = null;
  let webpBuffer: Buffer | null = null;

  if (detected.spec.isVector) {
    finalOriginal = sanitizeSvg(rawBuffer);
    const svgStr = finalOriginal.toString("utf8");
    const wMatch = svgStr.match(/\bwidth\s*=\s*["'](\d+(?:\.\d+)?)/i);
    const hMatch = svgStr.match(/\bheight\s*=\s*["'](\d+(?:\.\d+)?)/i);
    if (wMatch) width = Math.round(Number(wMatch[1]));
    if (hMatch) height = Math.round(Number(hMatch[1]));
    try {
      const meta = await sharp(finalOriginal).metadata();
      width = meta.width ?? width;
      height = meta.height ?? height;
      thumbnailBuffer = await sharp(finalOriginal)
        .resize(480, 480, { fit: "inside", withoutEnlargement: true })
        .png()
        .toBuffer();
      thumbnailExt = "png";
    } catch {
      // SVG can be served directly even if raster thumbnail fails
    }
    return {
      originalBuffer: finalOriginal,
      thumbnailBuffer,
      thumbnailExt,
      webpBuffer: null,
      format: detected.spec.format,
      extension: detected.extension,
      mimeType: detected.mimeType,
      width,
      height,
      fileSize: finalOriginal.length,
      isAnimated: false,
    };
  }

  // Try decoding raster image with sharp (preserving animation when supported)
  try {
    const pipeline = sharp(finalOriginal, { animated: true, failOn: "none" });
    const meta = await pipeline.metadata();
    width = meta.width ?? null;
    height = meta.pageHeight ?? meta.height ?? null;
    if ((meta.pages ?? 1) > 1) {
      isAnimated = true;
    }

    // Generate aspect-ratio-preserving thumbnail (max 480px)
    if (isAnimated) {
      thumbnailBuffer = await sharp(finalOriginal, { animated: true, failOn: "none" })
        .resize(480, 480, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
      thumbnailExt = "webp";
    } else {
      thumbnailBuffer = await sharp(finalOriginal, { failOn: "none" })
        .rotate()
        .resize(480, 480, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      thumbnailExt = "webp";
    }

    // Generate responsive WebP display version (max 1600px, preserving animation)
    webpBuffer = await sharp(finalOriginal, { animated: isAnimated, failOn: "none" })
      .rotate()
      .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 88 })
      .toBuffer();
  } catch {
    // Graceful fallback: for RAW or HEIC/HEIF/ICO where libvips codec isn't built in,
    // preserve the original image intact without failing the upload.
    if (!detected.spec.isRaw && detected.spec.format !== "heic" && detected.spec.format !== "heif" && detected.spec.format !== "ico") {
      throw new HttpError(400, `Corrupted or unreadable ${detected.spec.label} image file.`);
    }
  }

  return {
    originalBuffer: finalOriginal,
    thumbnailBuffer,
    thumbnailExt,
    webpBuffer,
    format: detected.spec.format,
    extension: detected.extension,
    mimeType: detected.mimeType,
    width,
    height,
    fileSize: finalOriginal.length,
    isAnimated,
  };
}

export async function saveUniversalImageFiles(
  processed: ProcessedUniversalImage,
  moduleName: string,
  recordId: string,
): Promise<{ originalPath: string; thumbnailPath: string | null; webpPath: string | null }> {
  const safeModule = moduleName.replace(/[^a-zA-Z0-9_-]/g, "") || "general";
  const safeRecord = recordId.replace(/[^a-zA-Z0-9_-]/g, "") || "default";
  const relDir = path.posix.join("universal_images", safeModule, safeRecord);
  const absDir = path.join(STORAGE_ROOT, relDir);
  await fs.mkdir(absDir, { recursive: true });

  const baseId = crypto.randomUUID();
  const origName = `${baseId}.${processed.extension}`;
  await fs.writeFile(path.join(absDir, origName), processed.originalBuffer);
  const originalPath = path.posix.join(relDir, origName);

  let thumbnailPath: string | null = null;
  if (processed.thumbnailBuffer && processed.thumbnailExt) {
    const thumbName = `${baseId}_thumb.${processed.thumbnailExt}`;
    await fs.writeFile(path.join(absDir, thumbName), processed.thumbnailBuffer);
    thumbnailPath = path.posix.join(relDir, thumbName);
  }

  let webpPath: string | null = null;
  if (processed.webpBuffer) {
    const webpName = `${baseId}_web.webp`;
    await fs.writeFile(path.join(absDir, webpName), processed.webpBuffer);
    webpPath = path.posix.join(relDir, webpName);
  }

  return { originalPath, thumbnailPath, webpPath };
}
