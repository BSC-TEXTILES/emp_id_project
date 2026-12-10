import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { HttpError } from "./http";
import { validateAndSecureFile, EXT_BY_MIME as SECURE_EXT_BY_MIME, detectMagicMime } from "./security/file-validator";
import { validateAndOptimizeProfilePhoto, OptimizedImage } from "./security/image-optimizer";

function resolveStorageRoot(): string {
  const cwd = process.cwd();
  // On Hostinger Linux, domains are structured as /home/<user>/domains/<domain_name>/
  // Place persistent uploads in /home/<user>/domains/<domain_name>/storage outside git/webroot
  const hostingerDomainMatch = cwd.match(/^(\/home\/[^/]+\/domains\/[^/]+)/);
  if (hostingerDomainMatch) {
    return path.join(hostingerDomainMatch[1], "storage");
  }
  // Hostinger switches version directories on every deploy. Keep uploads beside
  // hbuilds, outside both the version tree and the public web root.
  const deploymentMarker = `${path.sep}hbuilds${path.sep}`;
  const markerIndex = cwd.indexOf(deploymentMarker);
  if (process.env.NODE_ENV === "production" && markerIndex >= 0) {
    return path.join(cwd.slice(0, markerIndex), "storage");
  }
  const envVal = process.env.STORAGE_ROOT;
  if (envVal && path.isAbsolute(envVal) && !envVal.includes(`${path.sep}hbuilds${path.sep}`)) return path.resolve(envVal);
  const root = cwd.endsWith("frontend") || cwd.endsWith("backend") ? path.resolve(cwd, "..") : cwd;
  return path.resolve(root, envVal ?? "backend/storage");
}

export const STORAGE_ROOT = resolveStorageRoot();

function sanitizeRelative(relativePath: string): string {
  return relativePath.replace(/^[/\\]+/, "").replace(/\\/g, "/");
}

const MAX_BYTES = Number(process.env.MAX_UPLOAD_MB ?? 15) * 1024 * 1024;

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const ALLOWED_DOC_TYPES = [
  ...ALLOWED_IMAGE_TYPES,
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
];

/** Sniffs the real file signature so a renamed executable cannot pass as an image. */
export function detectMime(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return "image/webp";
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  return null;
}

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export type StoredFile = {
  relativePath: string;
  mimeType: string;
  size: number;
  originalName: string;
};

export async function saveUploadedFile(
  file: File,
  options: { folder: string; allowed: string[]; maxBytes?: number },
): Promise<StoredFile> {
  const validated = await validateAndSecureFile(file, {
    allowedTypes: options.allowed,
    maxBytes: options.maxBytes ?? MAX_BYTES,
    folder: options.folder,
    rejectActiveContent: true,
    scanForMalware: true,
  });

  const safeFolder = options.folder.replace(/[^a-zA-Z0-9/_-]/g, "");
  const dir = path.join(STORAGE_ROOT, safeFolder);
  await fs.mkdir(dir, { recursive: true });
  const filename = validated.safeFileName;
  const absolute = path.join(dir, filename);
  await fs.writeFile(absolute, validated.buffer, { mode: 0o600 });

  return {
    relativePath: path.posix.join(safeFolder, filename),
    mimeType: validated.mimeType,
    size: validated.size,
    originalName: file.name || filename,
  };
}

/**
 * Saves an employee profile photo with optimization.
 * Generates optimized variants: thumbnail, WebP, and square avatar.
 */
export async function saveProfilePhoto(
  file: File,
  options: { folder: string; maxBytes?: number } = { folder: "photos/employees" },
): Promise<{ optimized: OptimizedImage; relativePath: string }> {
  // Validation failures (bad format, too small, corrupt file) are the uploader's
  // mistake: report them as 422 with the reason instead of a 500.
  const optimized = await validateAndOptimizeProfilePhoto(file, {
    maxBytes: options.maxBytes ?? MAX_BYTES,
    thumbnailSize: 300,
    avatarSize: 128,
    webpQuality: 80,
    jpegQuality: 85,
    maxOriginalDimension: 2000,
  }).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : "The photograph could not be processed";
    // Our own validator messages are user-facing; anything else comes from the
    // image decoder and means the file is not a readable image.
    const ownMessage = /^(No file|The uploaded file|File |Unsupported image format|Invalid image|Image resolution)/.test(message);
    throw new HttpError(
      422,
      ownMessage ? message : "The photograph could not be read. Upload a valid JPEG, PNG or WebP image.",
    );
  });

  // Save the optimized original (resized if needed)
  const originalPath = `photos/employees/${Date.now()}_${crypto.randomBytes(12).toString("hex")}.${optimized.original.format === "jpeg" ? "jpg" : optimized.original.format}`;
  const originalAbs = path.join(STORAGE_ROOT, originalPath);
  await fs.mkdir(path.dirname(originalAbs), { recursive: true });
  await fs.writeFile(originalAbs, optimized.original.buffer, { mode: 0o600 });

  // The optimized variants are already saved by optimizeProfilePhoto

  return {
    optimized,
    relativePath: originalPath,
  };
}

export async function readStoredFile(relativePath: string): Promise<{ buffer: Buffer; absolute: string }> {
  const clean = sanitizeRelative(relativePath);
  const absolute = path.resolve(STORAGE_ROOT, clean);
  if (!absolute.startsWith(STORAGE_ROOT + path.sep) && absolute !== STORAGE_ROOT) {
    throw new HttpError(400, "Invalid file path");
  }
  try {
    const buffer = await fs.readFile(absolute);
    return { buffer, absolute };
  } catch {
    const fallbackBuffer = await tryReadLocal(relativePath);
    if (fallbackBuffer) {
      return { buffer: fallbackBuffer, absolute };
    }
    throw new HttpError(404, "File not found on the server");
  }
}

export async function deleteStoredFile(relativePath: string): Promise<void> {
  const clean = sanitizeRelative(relativePath);
  const absolute = path.resolve(STORAGE_ROOT, clean);
  if (!absolute.startsWith(STORAGE_ROOT + path.sep)) return;
  await fs.rm(absolute, { force: true }).catch(() => undefined);
}

export function absolutePath(relativePath: string): string {
  const clean = sanitizeRelative(relativePath);
  const absolute = path.resolve(STORAGE_ROOT, clean);
  if (!absolute.startsWith(STORAGE_ROOT + path.sep)) throw new HttpError(400, "Invalid file path");
  return absolute;
}

/** Reads a local file into a buffer, falling back to null when missing. */
export async function tryReadLocal(relativePath: string | null): Promise<Buffer | null> {
  if (!relativePath) return null;
  const clean = sanitizeRelative(relativePath);
  const cwd = process.cwd();
  const hostingerMatch = cwd.match(/^(\/home\/[^/]+\/domains\/[^/]+)/);
  const hostingerRoot = hostingerMatch ? path.join(hostingerMatch[1], "storage") : null;
  const candidates = [
    path.resolve(STORAGE_ROOT, clean),
    ...(hostingerRoot ? [path.resolve(hostingerRoot, clean)] : []),
    path.resolve(cwd, "backend/storage", clean),
    path.resolve(cwd, "storage", clean),
    path.resolve(cwd, "../backend/storage", clean),
    path.resolve(cwd, "../../backend/storage", clean),
  ];
  for (const abs of candidates) {
    try {
      const b = await fs.readFile(abs);
      if (b && b.length > 0) return b;
    } catch {
      // try next path
    }
  }
  return null;
}

/**
 * Deletes a stored file, rejecting paths outside the storage root. Unlike
 * deleteStoredFile it reports real failures (a missing file is not one).
 */
export async function deleteStoredFileStrict(relativePath: string): Promise<void> {
  const clean = sanitizeRelative(relativePath);
  const absolute = path.resolve(STORAGE_ROOT, clean);
  if (!absolute.startsWith(STORAGE_ROOT + path.sep)) throw new Error("Refused to delete a path outside storage");
  await fs.rm(absolute, { force: true });
}
