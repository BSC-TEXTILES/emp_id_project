/**
 * Photo normalisation for every uploaded photograph (employee, registration,
 * job application).
 *
 * One file is stored per upload: auto-rotated from EXIF, stripped of metadata
 * (camera, GPS), limited to `maxDimension` and re-compressed. Smaller sizes
 * (list thumbnails, avatars) are derived on request by the photo route and
 * cached in memory, so no derivative copies accumulate on disk.
 */

import sharp, { type Metadata, type OutputInfo } from "sharp";
import crypto from "crypto";

export type PhotoFormat = "jpeg" | "png" | "webp";

export interface NormalizedPhoto {
  buffer: Buffer;
  format: PhotoFormat;
  mimeType: string;
  extension: "jpg" | "png" | "webp";
  width: number;
  height: number;
  /** SHA-256 of the uploaded bytes: identical uploads give the same hash. */
  contentHash: string;
  original: { size: number; width: number; height: number; format: string };
}

export interface PhotoNormalizeOptions {
  maxDimension?: number;
  jpegQuality?: number;
  webpQuality?: number;
  /** Smallest accepted width and height in pixels. */
  minDimension?: number;
}

const MIME: Record<PhotoFormat, { mimeType: string; extension: NormalizedPhoto["extension"] }> = {
  jpeg: { mimeType: "image/jpeg", extension: "jpg" },
  png: { mimeType: "image/png", extension: "png" },
  webp: { mimeType: "image/webp", extension: "webp" },
};

/** A photo that cannot be accepted; the message is safe to show the uploader. */
export class PhotoRejectedError extends Error {}

export function sha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/**
 * Validates and normalises an image buffer. JPEG stays JPEG and WebP stays
 * WebP; an opaque PNG (usually a phone screenshot or scan) becomes JPEG, while a
 * PNG with transparency stays PNG so the transparency is not lost.
 */
export async function normalizePhoto(input: Buffer, options: PhotoNormalizeOptions = {}): Promise<NormalizedPhoto> {
  const { maxDimension = 2000, jpegQuality = 85, webpQuality = 85, minDimension = 50 } = options;
  if (input.length === 0) throw new PhotoRejectedError("The uploaded file is empty (0 bytes)");

  let meta: Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new PhotoRejectedError("The photograph could not be read. Upload a valid JPEG, PNG or WebP image.");
  }
  if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) {
    throw new PhotoRejectedError("Unsupported image format. Only JPEG, PNG and WebP are allowed for photographs.");
  }
  if (!meta.width || !meta.height) throw new PhotoRejectedError("Invalid image: could not determine dimensions");
  if (meta.width < minDimension || meta.height < minDimension) {
    throw new PhotoRejectedError(`Image resolution too small. Minimum is ${minDimension}x${minDimension}px.`);
  }
  if (meta.width > 10000 || meta.height > 10000) {
    throw new PhotoRejectedError("Image resolution too large. Maximum is 10000x10000px.");
  }

  const format: PhotoFormat =
    meta.format === "webp" ? "webp" : meta.format === "png" && meta.hasAlpha ? "png" : "jpeg";
  let pipeline = sharp(input, { failOn: "error" })
    .rotate()
    .resize(maxDimension, maxDimension, { fit: "inside", withoutEnlargement: true });
  if (format === "jpeg") pipeline = pipeline.flatten({ background: "#ffffff" }).jpeg({ quality: jpegQuality, mozjpeg: true });
  else if (format === "webp") pipeline = pipeline.webp({ quality: webpQuality, effort: 4 });
  else pipeline = pipeline.png({ compressionLevel: 9, adaptiveFiltering: true });

  let result: { data: Buffer; info: OutputInfo };
  try {
    result = await pipeline.toBuffer({ resolveWithObject: true });
  } catch {
    throw new PhotoRejectedError("The photograph could not be read. Upload a valid JPEG, PNG or WebP image.");
  }

  return {
    buffer: result.data,
    format,
    ...MIME[format],
    width: result.info.width,
    height: result.info.height,
    contentHash: sha256(input),
    original: { size: input.length, width: meta.width, height: meta.height, format: meta.format },
  };
}

/** Reads an uploaded File and normalises it, enforcing the byte limit first. */
export async function validateAndNormalizePhoto(
  file: File | { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> },
  options: PhotoNormalizeOptions & { maxBytes?: number } = {},
): Promise<NormalizedPhoto> {
  const { maxBytes = 15 * 1024 * 1024, ...rest } = options;
  if (!file) throw new PhotoRejectedError("No file provided for upload");
  if (file.size === 0) throw new PhotoRejectedError("The uploaded file is empty (0 bytes)");
  if (file.size > maxBytes) {
    throw new PhotoRejectedError(`File exceeds the maximum permitted size of ${Math.round(maxBytes / 1024 / 1024)} MB`);
  }
  return normalizePhoto(Buffer.from(await file.arrayBuffer()), rest);
}

/**
 * Square thumbnail for lists and avatars, generated from the stored photo.
 * Results are kept in a small in-memory LRU keyed by the stored path (stored
 * file names are unique per upload, so a path never changes content).
 */
const THUMB_CACHE_MAX_BYTES = 16 * 1024 * 1024;
const thumbCache = new Map<string, Buffer>();
let thumbCacheBytes = 0;

export async function photoThumbnail(storedPath: string, source: Buffer, size: number): Promise<Buffer> {
  const key = `${storedPath}@${size}`;
  const hit = thumbCache.get(key);
  if (hit) {
    thumbCache.delete(key);
    thumbCache.set(key, hit);
    return hit;
  }
  const thumb = await sharp(source, { failOn: "none" })
    .rotate()
    .resize(size, size, { fit: "cover", position: sharp.strategy.attention })
    .webp({ quality: 78 })
    .toBuffer();
  thumbCache.set(key, thumb);
  thumbCacheBytes += thumb.length;
  while (thumbCacheBytes > THUMB_CACHE_MAX_BYTES && thumbCache.size > 1) {
    const [oldestKey, oldest] = thumbCache.entries().next().value as [string, Buffer];
    thumbCache.delete(oldestKey);
    thumbCacheBytes -= oldest.length;
  }
  return thumb;
}
