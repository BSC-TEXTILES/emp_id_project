/** Preserve JPEG/PNG bytes; convert WebP only when the export format needs it. */
export async function exportPhoto(photo: Uint8Array): Promise<Buffer> {
  const buffer = Buffer.from(photo);
  if (buffer.subarray(0, 4).toString() !== "RIFF") return buffer;
  const { default: sharp } = await import("sharp");
  return sharp(buffer).rotate().png().toBuffer();
}
