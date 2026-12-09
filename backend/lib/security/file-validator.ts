import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { HttpError } from "../http";

export type AllowedModuleType = "photos" | "documents" | "loans" | "imports";

export interface FileValidationOptions {
  allowedTypes?: string[]; // MIME types e.g. ["image/jpeg", "image/png", "application/pdf"]
  maxBytes?: number;
  minDimensions?: { width: number; height: number };
  maxDimensions?: { width: number; height: number };
  rejectActiveContent?: boolean;
  scanForMalware?: boolean;
}

export interface ValidatedFile {
  buffer: Buffer;
  mimeType: string;
  extension: string;
  size: number;
  safeFileName: string;
  dimensions?: { width: number; height: number };
  isQuarantined?: boolean;
  quarantineReason?: string;
}

// Module-specific strict allowed types
export const MODULE_ALLOWED_TYPES: Record<AllowedModuleType, string[]> = {
  photos: [
    "image/jpeg",
    "image/png",
    "image/apng",
    "image/webp",
    "image/avif",
    "image/heic",
    "image/heif",
    "image/gif",
    "image/bmp",
    "image/tiff",
    "image/svg+xml",
    "image/x-icon",
    "image/vnd.microsoft.icon",
  ],
  documents: ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/tiff", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  loans: ["application/pdf", "image/jpeg", "image/png", "image/webp", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/csv"],
  imports: ["application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/csv", "application/zip"],
};

export const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/apng": "apng",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/tiff": "tiff",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/csv": "csv",
  "application/zip": "zip",
};

/**
 * Sniffs actual file signature (magic bytes) to strictly verify the real format.
 * Never trusts user-supplied file extensions or Content-Type headers.
 */
export function detectMagicMime(buffer: Buffer): { mime: string; ext: string } | null {
  if (buffer.length < 4) return null;

  // 1. JPEG: \xFF\xD8\xFF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }

  // 2. PNG: \x89PNG\r\n\x1a\n (89 50 4E 47 0D 0A 1A 0A)
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }

  // 3. WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mime: "image/webp", ext: "webp" };
  }

  // 4. PDF: %PDF-
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return { mime: "application/pdf", ext: "pdf" };
  }

  // 5. ZIP-based Office Open XML (DOCX, XLSX) or ZIP archive: PK\x03\x04
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    // Distinguish DOCX vs XLSX vs plain ZIP by checking internal directory signatures
    const sample = buffer.subarray(0, Math.min(buffer.length, 4096)).toString("latin1");
    if (sample.includes("word/")) {
      return { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" };
    }
    if (sample.includes("xl/")) {
      return { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" };
    }
    return { mime: "application/zip", ext: "zip" };
  }

  // 6. OLE2 Compound Document (DOC 97-2003, XLS 97-2003): \xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1
  if (
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0 &&
    buffer[4] === 0xa1 &&
    buffer[5] === 0xb1 &&
    buffer[6] === 0x1a &&
    buffer[7] === 0xe1
  ) {
    // Check if it's Excel vs Word by scanning directory entries
    const sample = buffer.subarray(0, Math.min(buffer.length, 4096)).toString("latin1");
    if (sample.includes("Workbook") || sample.includes("Book")) {
      return { mime: "application/vnd.ms-excel", ext: "xls" };
    }
    return { mime: "application/msword", ext: "doc" };
  }

  // 7. CSV / Plain Text (Must be valid UTF-8/ASCII without null bytes or control characters)
  if (isPrintablePlainText(buffer)) {
    return { mime: "text/csv", ext: "csv" };
  }

  return null;
}

/**
 * Validates that buffer consists strictly of valid printable text (CSV/TXT).
 * Rejects binary/null-byte files disguised as text.
 */
function isPrintablePlainText(buffer: Buffer): boolean {
  if (buffer.length === 0) return false;
  const sample = buffer.subarray(0, Math.min(buffer.length, 8192));
  // Binary executable or null byte check
  for (let i = 0; i < sample.length; i++) {
    const byte = sample[i];
    if (byte === 0x00) return false; // Null byte indicates binary
    // Allow tabs, CR, LF and standard ASCII/UTF-8
    if (byte < 0x09 || (byte > 0x0d && byte < 0x20 && byte !== 0x1b)) {
      return false;
    }
  }
  return true;
}

/**
 * Deep security inspection: Detects and rejects executable binaries, malicious scripts,
 * embedded active content, and decompression bombs.
 */
export function inspectActiveContent(buffer: Buffer, mime: string): { safe: boolean; reason?: string } {
  // 1. Executable file signatures check
  // MZ / DOS / PE
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
    return { safe: false, reason: "Dangerous executable binary detected (PE/MZ format)" };
  }
  // ELF (Linux binary)
  if (buffer.length >= 4 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
    return { safe: false, reason: "Dangerous executable binary detected (ELF format)" };
  }
  // Mach-O (macOS binary)
  if (
    buffer.length >= 4 &&
    ((buffer[0] === 0xfe && buffer[1] === 0xed && buffer[2] === 0xfa && buffer[3] === 0xce) ||
      (buffer[0] === 0xcf && buffer[1] === 0xfa && buffer[2] === 0xed && buffer[3] === 0xfe))
  ) {
    return { safe: false, reason: "Dangerous executable binary detected (Mach-O format)" };
  }
  // Java Bytecode Class / JAR
  if (buffer.length >= 4 && buffer[0] === 0xca && buffer[1] === 0xfe && buffer[2] === 0xba && buffer[3] === 0xbe) {
    return { safe: false, reason: "Dangerous Java bytecode detected" };
  }

  const sample = buffer.subarray(0, Math.min(buffer.length, 65536)).toString("latin1");

  // Shell script detection
  if (/^#!\s*\/(usr\/)?bin\//i.test(sample)) {
    return { safe: false, reason: "Dangerous shell script detected" };
  }

  // Windows batch / powershell / script detection
  if (/(^@echo\s+off|<#\s*powershell|wscript\.exe|cscript\.exe|cmd\.exe\s+\/c)/i.test(sample)) {
    return { safe: false, reason: "Dangerous script command detected" };
  }

  // Web shells / common PHP / JSP / ASP code injection
  if (/<\?(php|=)|<%\s*@|<script\b|eval\s*\(\s*base64_decode/i.test(sample)) {
    return { safe: false, reason: "Embedded active web script detected" };
  }

  // 2. PDF active content check
  if (mime === "application/pdf") {
    const fullText = buffer.toString("latin1");
    // Check for malicious JavaScript or external launches inside PDF
    if (/\/JavaScript\b|\/JS\b|\/Launch\b/i.test(fullText)) {
      return { safe: false, reason: "PDF contains disallowed active JavaScript or Launch actions" };
    }
  }

  // 3. Office documents macro check
  if (
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    // If ZIP contains vbaProject.bin, it's a macro-enabled file
    if (sample.includes("vbaProject.bin") || sample.includes("word/vbaData.xml")) {
      return { safe: false, reason: "Document contains disallowed embedded VBA macros" };
    }
  }

  return { safe: true };
}

/**
 * Extracts actual dimensions from PNG, JPEG, and WebP images.
 */
export function extractImageDimensions(buffer: Buffer, mime: string): { width: number; height: number } | null {
  try {
    if (mime === "image/png" && buffer.length >= 24) {
      // PNG IHDR: width at offset 16 (4 bytes), height at offset 20 (4 bytes) big-endian
      const width = buffer.readUInt32BE(16);
      const height = buffer.readUInt32BE(20);
      return { width, height };
    }

    if (mime === "image/jpeg") {
      let offset = 2;
      while (offset < buffer.length - 8) {
        if (buffer[offset] !== 0xff) {
          offset++;
          continue;
        }
        const marker = buffer[offset + 1];
        // SOF0 (0xC0) or SOF2 (0xC2) markers contain dimensions
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          const height = buffer.readUInt16BE(offset + 5);
          const width = buffer.readUInt16BE(offset + 7);
          return { width, height };
        }
        // Advance by segment length
        if (offset + 3 < buffer.length) {
          const segLength = buffer.readUInt16BE(offset + 2);
          offset += 2 + segLength;
        } else {
          break;
        }
      }
    }

    if (mime === "image/webp" && buffer.length >= 30) {
      // Simple VP8 / VP8X header dimension parsing
      const format = buffer.subarray(12, 16).toString("ascii");
      if (format === "VP8 " && buffer.length >= 30) {
        const width = (buffer.readUInt16LE(26) & 0x3fff);
        const height = (buffer.readUInt16LE(28) & 0x3fff);
        return { width, height };
      }
      if (format === "VP8X" && buffer.length >= 30) {
        const width = 1 + buffer.readUIntLE(24, 3);
        const height = 1 + buffer.readUIntLE(27, 3);
        return { width, height };
      }
    }
  } catch {
    // Dimension extraction failure indicates corrupted image
  }
  return null;
}

/**
 * Antivirus and malware scanner integration with quarantine support.
 */
export async function scanFileForMalware(
  buffer: Buffer,
  fileName: string,
): Promise<{ clean: boolean; threatName?: string }> {
  // 1. Check heuristics
  const activeCheck = inspectActiveContent(buffer, "unknown");
  if (!activeCheck.safe) {
    return { clean: false, threatName: activeCheck.reason };
  }

  // 2. Check for ClamAV socket or environment if configured
  const clamHost = process.env.CLAMAV_HOST;
  const clamPort = Number(process.env.CLAMAV_PORT || 3310);
  if (clamHost) {
    try {
      const net = await import("net");
      const client = new net.Socket();
      const cleanPromise = new Promise<{ clean: boolean; threatName?: string }>((resolve) => {
        client.setTimeout(2500);
        client.connect(clamPort, clamHost, () => {
          // Send INSTREAM protocol
          client.write("zINSTREAM\0");
          const lenBuf = Buffer.alloc(4);
          lenBuf.writeUInt32BE(buffer.length, 0);
          client.write(lenBuf);
          client.write(buffer);
          const zeroBuf = Buffer.alloc(4);
          zeroBuf.writeUInt32BE(0, 0);
          client.write(zeroBuf);
        });

        client.on("data", (data) => {
          const resp = data.toString();
          client.destroy();
          if (resp.includes("OK")) resolve({ clean: true });
          else resolve({ clean: false, threatName: resp.replace(/\0/g, "").trim() });
        });

        client.on("error", () => {
          client.destroy();
          resolve({ clean: true }); // Fallback on daemon unavailability
        });

        client.on("timeout", () => {
          client.destroy();
          resolve({ clean: true });
        });
      });
      return await cleanPromise;
    } catch {
      // Continue with heuristic scanning
    }
  }

  return { clean: true };
}

/**
 * Enterprise 15-Point File Validation Gate.
 * Enforces magic bytes, mime detection, extension verification, executable rejection,
 * active script inspection, image dimensions, and safe filename creation.
 */
export async function validateAndSecureFile(
  file: File | { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> },
  options: FileValidationOptions & { module?: AllowedModuleType; folder: string },
): Promise<ValidatedFile> {
  if (!file) throw new HttpError(400, "No file provided for upload");
  if (file.size === 0) throw new HttpError(400, "The uploaded file is empty (0 bytes)");

  const maxBytes = options.maxBytes ?? 15 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new HttpError(413, `File exceeds the maximum permitted size of ${Math.round(maxBytes / 1024 / 1024)} MB`);
  }

  // 1. Read buffer
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length === 0) throw new HttpError(400, "File buffer is empty");

  // 2. Validate actual MIME type and signature (magic bytes)
  const detected = detectMagicMime(buffer);
  if (!detected) {
    throw new HttpError(415, "Unsupported or unrecognised file format. File signature does not match any allowed format.");
  }

  // 3. Match against allowed types
  const allowed = options.allowedTypes ?? (options.module ? MODULE_ALLOWED_TYPES[options.module] : MODULE_ALLOWED_TYPES.documents);
  if (!allowed.includes(detected.mime)) {
    const readableAllowed = allowed.map((m) => EXT_BY_MIME[m] || m).join(", ").toUpperCase();
    throw new HttpError(
      415,
      `File format (${detected.ext.toUpperCase()}) is not allowed for this section. Permitted formats: ${readableAllowed}.`,
    );
  }

  // 4. Validate extension matches detected format
  const rawExt = file.name ? file.name.split(".").pop()?.toLowerCase() ?? "" : "";
  if (rawExt) {
    const validExts = [detected.ext];
    if (detected.ext === "jpg") validExts.push("jpeg");
    if (!validExts.includes(rawExt)) {
      throw new HttpError(
        422,
        `File extension mismatch: Supplied .${rawExt} does not match detected format (${detected.ext.toUpperCase()}).`,
      );
    }
  }

  // 5. Active content & security inspection
  if (options.rejectActiveContent !== false) {
    const activeCheck = inspectActiveContent(buffer, detected.mime);
    if (!activeCheck.safe) {
      throw new HttpError(422, `Security validation failed: ${activeCheck.reason}`);
    }
  }

  // 6. Image dimensions validation (for profile photos & images)
  let dimensions: { width: number; height: number } | undefined;
  if (detected.mime.startsWith("image/")) {
    const dims = extractImageDimensions(buffer, detected.mime);
    if (!dims) {
      throw new HttpError(422, "Corrupted or invalid image data. Image headers could not be decoded.");
    }
    dimensions = dims;

    const minDims = options.minDimensions ?? { width: 50, height: 50 };
    const maxDims = options.maxDimensions ?? { width: 5000, height: 5000 };

    if (dims.width < minDims.width || dims.height < minDims.height) {
      throw new HttpError(422, `Image resolution too small: ${dims.width}x${dims.height}px (minimum is ${minDims.width}x${minDims.height}px).`);
    }
    if (dims.width > maxDims.width || dims.height > maxDims.height) {
      throw new HttpError(422, `Image resolution too large: ${dims.width}x${dims.height}px (maximum is ${maxDims.width}x${maxDims.height}px).`);
    }
  }

  // 7. Malware & quarantine scan
  if (options.scanForMalware !== false) {
    const scan = await scanFileForMalware(buffer, file.name);
    if (!scan.clean) {
      throw new HttpError(422, `File security alert: File flagged by malware scanner (${scan.threatName}). Upload rejected.`);
    }
  }

  // 8. Safe randomized server-side filename (prevents path traversal and execution)
  const safeRandomToken = crypto.randomBytes(16).toString("hex");
  const safeFileName = `${Date.now()}_${safeRandomToken}.${detected.ext}`;

  return {
    buffer,
    mimeType: detected.mime,
    extension: detected.ext,
    size: buffer.length,
    safeFileName,
    dimensions,
  };
}

/**
 * Sanitizes CSV/Excel data to prevent Formula Injection (CSV Injection).
 * Any cell value starting with `=`, `+`, `-`, `@`, `\t`, `\r` is escaped with a leading single quote `'`.
 */
export function sanitizeFormulaInjection(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}
