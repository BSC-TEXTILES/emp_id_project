import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { HttpError } from "./http";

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
export const ALLOWED_DOC_TYPES = [...ALLOWED_IMAGE_TYPES, "application/pdf"];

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
  const maxBytes = options.maxBytes ?? MAX_BYTES;
  if (!file || typeof file === "string") throw new HttpError(400, "No file provided");
  if (file.size === 0) throw new HttpError(400, "The uploaded file is empty");
  if (file.size > maxBytes) {
    throw new HttpError(413, `File is too large. Maximum size is ${Math.round(maxBytes / 1024 / 1024)} MB`);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const mime = detectMime(buffer);
  if (!mime || !options.allowed.includes(mime)) {
    throw new HttpError(415, "Unsupported file type. Allowed: JPG, PNG, WEBP" + (options.allowed.includes("application/pdf") ? ", PDF" : ""));
  }

  const safeFolder = options.folder.replace(/[^a-zA-Z0-9/_-]/g, "");
  const dir = path.join(STORAGE_ROOT, safeFolder);
  await fs.mkdir(dir, { recursive: true });
  const filename = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}.${EXT_BY_MIME[mime]}`;
  const absolute = path.join(dir, filename);
  await fs.writeFile(absolute, buffer, { mode: 0o600 });

  return {
    relativePath: path.posix.join(safeFolder, filename),
    mimeType: mime,
    size: buffer.length,
    originalName: file.name || filename,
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
