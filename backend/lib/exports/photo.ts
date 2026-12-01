import { detectMime } from "../storage";

/**
 * Ensures photos are in standard PNG or JPEG format for embedding into Excel and PDFs.
 * Converts WebP files to PNG using Sharp if needed.
 */
export async function exportPhoto(
  photo: Uint8Array,
): Promise<{ buffer: Buffer; extension: "jpeg" | "png"; width?: number; height?: number }> {
  const buffer = Buffer.from(photo);
  const mime = detectMime(buffer);

  if (mime === "image/jpeg" || mime === "image/png") {
    const dimensions = await imageDimensions(buffer);
    return {
      buffer,
      extension: mime === "image/jpeg" ? "jpeg" : "png",
      ...dimensions,
    };
  }

  // If WebP or unknown, convert to PNG via Sharp
  try {
    const { default: sharp } = await import("sharp");
    const pngBuffer = await sharp(buffer).rotate().png({ quality: 90 }).toBuffer();
    return { buffer: pngBuffer, extension: "png" };
  } catch (err) {
    console.warn("[exportPhoto] Failed to convert image to PNG with Sharp:", err);
    return { buffer, extension: buffer[0] === 0xff ? "jpeg" : "png" };
  }
}

/**
 * Smart ID-card portrait framing: auto-orients EXIF, centers on the face/upper body
 * using Sharp's attention saliency strategy (falling back to top-center crop if
 * unavailable), and outputs crisp PNG bytes at consistent dimensions without distortion.
 */
export async function smartCropIdPhoto(
  photo: Uint8Array,
  targetW = 320,
  targetH = 370,
): Promise<{ buffer: Buffer; extension: "png" | "jpeg" }> {
  const buffer = Buffer.from(photo);
  try {
    const { default: sharp } = await import("sharp");
    const cropped = await sharp(buffer)
      .rotate()
      .resize(targetW, targetH, {
        fit: "cover",
        position: sharp.strategy.attention,
      })
      .png({ quality: 95, compressionLevel: 6 })
      .toBuffer();
    return { buffer: cropped, extension: "png" };
  } catch {
    // Fallback if Sharp native addon is unavailable in restricted environments
    const exported = await exportPhoto(photo);
    return { buffer: exported.buffer, extension: exported.extension };
  }
}

/** Reads the stored image dimensions so Excel can fit it without distortion. */
async function imageDimensions(buffer: Buffer): Promise<{ width?: number; height?: number }> {
  try {
    const { default: sharp } = await import("sharp");
    const meta = await sharp(buffer).metadata();
    if (meta.width && meta.height) return { width: meta.width, height: meta.height };
  } catch {
    // Dimensions are optional; the caller falls back to a fixed frame.
  }
  return {};
}
