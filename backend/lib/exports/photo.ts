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
